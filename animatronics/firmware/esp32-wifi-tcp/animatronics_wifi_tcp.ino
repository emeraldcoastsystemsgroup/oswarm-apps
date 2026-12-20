/**
 *
 * Wiring: identical to firmware/esp32-pca9685 (PCA9685 SDA/SCL to ESP32 21/22, VCC 3.3 V, OE to
 * OE_PIN, separate 5-6 V servo rail on V+, shared GND only). Set WIFI_SSID and WIFI_PASS before
 * flashing; bind the ESP32 to a local LAN only — never expose TCP_PORT or WS_PORT to the internet.
 */
#include <WiFi.h>
#include <Wire.h>
#include <Adafruit_PWMServoDriver.h>
#include <mbedtls/sha1.h>
#include <mbedtls/base64.h>

static const char* WIFI_SSID = "CHANGE_ME_LAN_SSID";
static const char* WIFI_PASS = "CHANGE_ME_LAN_PASS";
static const char* PROTOCOL = "oshal-animatronics/1";
static const char* BOARD = "pca9685";
static const char* TRANSPORT = "wifi-tcp";
static const uint8_t CHANNELS = 16;
static const uint16_t TCP_PORT = 7337;
static const uint16_t WS_PORT = 7338;
static const uint32_t WATCHDOG_MS = 3000;   // matches WATCHDOG_MS in engine/protocol.ts
static const int OE_PIN = 4;
static const uint16_t HARD_MIN_US = 400;
static const uint16_t HARD_MAX_US = 2800;

Adafruit_PWMServoDriver pwm = Adafruit_PWMServoDriver(0x40);
WiFiServer tcpServer(TCP_PORT);
WiFiServer wsServer(WS_PORT);
WiFiClient tcpClient;
WiFiClient wsClient;
bool wsUpgraded = false;
uint16_t minUs[CHANNELS];
uint16_t maxUs[CHANNELS];
bool estopped = false;
uint32_t lastTrafficMs = 0;
char lineBuf[256];
size_t lineLen = 0;

static uint8_t checksumOf(const char* body, size_t len) {
  uint8_t x = 0;
  for (size_t i = 0; i < len; i++) x ^= (uint8_t)body[i];
  return x;
}

static void writeWsText(WiFiClient& c, const char* msg, size_t len) {
  if (!c.connected() || len > 125) return;
  uint8_t hdr[2] = { 0x81, (uint8_t)len };
  c.write(hdr, 2);
  c.write((const uint8_t*)msg, len);
}

static void replyTo(WiFiClient& c, bool asWs, const char* body) {
  char out[240];
  uint8_t x = checksumOf(body, strlen(body));
  int n = snprintf(out, sizeof(out), "%s*%02X\n", body, x);
  if (n <= 0) return;
  if (asWs) writeWsText(c, out, (size_t)n);
  else c.write((const uint8_t*)out, (size_t)n);
}

static void replyOk(WiFiClient& c, bool asWs, const char* ref) {
  char buf[64]; snprintf(buf, sizeof(buf), "OK %s", ref); replyTo(c, asWs, buf);
}
static void replyErr(WiFiClient& c, bool asWs, const char* ref, const char* reason) {
  char buf[128]; snprintf(buf, sizeof(buf), "ERR %s %s", ref, reason); replyTo(c, asWs, buf);
}

static void outputsOff() {
  digitalWrite(OE_PIN, HIGH);
  for (uint8_t ch = 0; ch < CHANNELS; ch++) pwm.setPWM(ch, 0, 0);
}
static void outputsOn() { digitalWrite(OE_PIN, LOW); }

static void setPulse(uint8_t ch, uint16_t us) {
  if (us < minUs[ch]) us = minUs[ch];
  if (us > maxUs[ch]) us = maxUs[ch];
  pwm.writeMicroseconds(ch, us);
}

static void handleFrame(WiFiClient& c, bool asWs, char* args) {
  char* seq = strtok(args, " ");
  if (!seq) { replyErr(c, asWs, "?", "frame needs a sequence number"); return; }
  if (estopped) { replyErr(c, asWs, seq, "estopped"); return; }
  char* pairs = strtok(NULL, " ");
  outputsOn();
  if (pairs) {
    char* item = strtok(pairs, ",");
    while (item) {
      char* eq = strchr(item, '=');
      if (!eq) { replyErr(c, asWs, seq, "bad output"); return; }
      *eq = '\0';
      int ch = atoi(item); long us = atol(eq + 1);
      if (ch < 0 || ch >= CHANNELS) { replyErr(c, asWs, seq, "channel out of range"); return; }
      if (us < HARD_MIN_US || us > HARD_MAX_US) { replyErr(c, asWs, seq, "pulse out of range"); return; }
      setPulse((uint8_t)ch, (uint16_t)us);
      item = strtok(NULL, ",");
    }
  }
  replyOk(c, asWs, seq);
}

static void handleLimits(WiFiClient& c, bool asWs, char* args) {
  char* chStr = strtok(args, " "); char* lo = strtok(NULL, " "); char* hi = strtok(NULL, " ");
  if (!chStr || !lo || !hi) { replyErr(c, asWs, "L", "limits need channel min max"); return; }
  int ch = atoi(chStr); long a = atol(lo); long b = atol(hi);
  if (ch < 0 || ch >= CHANNELS || a < HARD_MIN_US || b > HARD_MAX_US || a >= b) { replyErr(c, asWs, "L", "bad limits"); return; }
  minUs[ch] = (uint16_t)a; maxUs[ch] = (uint16_t)b;
  char ref[16]; snprintf(ref, sizeof(ref), "L %d", ch); replyOk(c, asWs, ref);
}

static void handleLine(WiFiClient& c, bool asWs, char* text, size_t len) {
  if (len < 3 || text[len - 3] != '*') { replyErr(c, asWs, "?", "missing checksum"); return; }
  uint8_t want = (uint8_t)strtol(text + len - 2, NULL, 16);
  text[len - 3] = '\0';
  if (checksumOf(text, len - 3) != want) { replyErr(c, asWs, "?", "bad checksum"); return; }
  lastTrafficMs = millis();
  char verb = text[0];
  char* args = (len - 3 > 1) ? text + 2 : NULL;
  switch (verb) {
    case 'H': { char buf[120]; snprintf(buf, sizeof(buf), "HELLO %s board=%s channels=%u transport=%s", PROTOCOL, BOARD, CHANNELS, TRANSPORT); replyTo(c, asWs, buf); break; }
    case 'F': if (args) handleFrame(c, asWs, args); else replyErr(c, asWs, "?", "frame needs a sequence number"); break;
    case 'L': if (args) handleLimits(c, asWs, args); else replyErr(c, asWs, "L", "limits need channel min max"); break;
    case 'E': estopped = true; outputsOff(); replyTo(c, asWs, "ESTOP"); break;
    case 'R': estopped = false; replyOk(c, asWs, "R"); break;
    default: replyErr(c, asWs, "?", "unknown message");
  }
}

static bool upgradeWebSocket(WiFiClient& c) {
  String key = "";
  uint32_t start = millis();
  while (c.connected() && millis() - start < 1500) {
    if (!c.available()) continue;
    String hdr = c.readStringUntil('\n');
    hdr.trim();
    if (hdr.startsWith("Sec-WebSocket-Key:")) { key = hdr.substring(18); key.trim(); }
    if (hdr.length() == 0) break;
  }
  if (!key.length()) return false;
  String src = key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
  uint8_t sha[20];
  mbedtls_sha1((const unsigned char*)src.c_str(), src.length(), sha);
  unsigned char accept[64]; size_t outLen = 0;
  mbedtls_base64_encode(accept, sizeof(accept), &outLen, sha, sizeof(sha));
  accept[outLen] = '\0';
  c.printf("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: %s\r\n\r\n", (char*)accept);
  return true;
}

static void pumpWsClient() {
  if (!wsClient || !wsClient.connected()) { if (wsUpgraded) { wsUpgraded = false; outputsOff(); } return; }
  while (wsClient.available() >= 2) {
    uint8_t b0 = (uint8_t)wsClient.read();
    uint8_t b1 = (uint8_t)wsClient.read();
    uint8_t op = b0 & 0x0f;
    if (op == 0x08) { wsClient.stop(); wsUpgraded = false; outputsOff(); return; }
    bool masked = (b1 & 0x80) != 0;
    size_t len = (size_t)(b1 & 0x7f);
    if (len >= 126 || !masked) { wsClient.stop(); wsUpgraded = false; outputsOff(); return; }
    uint8_t mask[4];
    if (wsClient.readBytes(mask, 4) != 4) return;
    char msg[128];
    if (wsClient.readBytes(msg, len) != len) return;
    for (size_t i = 0; i < len; i++) msg[i] ^= (char)mask[i & 3];
    msg[len] = '\0';
    char* cur = strtok(msg, "\n");
    while (cur) {
      size_t n = strlen(cur);
      if (n > 0 && cur[n - 1] == '\r') cur[--n] = '\0';
      if (n > 0) handleLine(wsClient, true, cur, n);
      cur = strtok(NULL, "\n");
    }
  }
}

void setup() {
  pinMode(OE_PIN, OUTPUT);
  digitalWrite(OE_PIN, HIGH);
  Wire.begin();
  pwm.begin();
  pwm.setOscillatorFrequency(27000000);
  pwm.setPWMFreq(50);
  for (uint8_t c = 0; c < CHANNELS; c++) { minUs[c] = HARD_MIN_US; maxUs[c] = HARD_MAX_US; }
  outputsOff();
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) delay(200);
  tcpServer.begin();
  wsServer.begin();
  lastTrafficMs = millis();
}

void loop() {
  if (!tcpClient || !tcpClient.connected()) { WiFiClient next = tcpServer.available(); if (next) { tcpClient = next; lineLen = 0; } }
  while (tcpClient && tcpClient.connected() && tcpClient.available()) {
    char ch = (char)tcpClient.read();
    if (ch == '\n') { if (lineLen > 0) { lineBuf[lineLen] = '\0'; handleLine(tcpClient, false, lineBuf, lineLen); } lineLen = 0; }
    else if (ch != '\r' && lineLen < sizeof(lineBuf) - 1) lineBuf[lineLen++] = ch;
    else if (lineLen >= sizeof(lineBuf) - 1) { lineLen = 0; replyErr(tcpClient, false, "?", "line too long"); }
  }
  if (!wsClient || !wsClient.connected()) {
    WiFiClient next = wsServer.available();
    if (next) { wsClient = next; wsUpgraded = upgradeWebSocket(wsClient); if (!wsUpgraded) wsClient.stop(); }
  }
  if (wsUpgraded) pumpWsClient();
  if (!estopped && millis() - lastTrafficMs > WATCHDOG_MS) { outputsOff(); lastTrafficMs = millis(); }
}
