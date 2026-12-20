/**
 *
 * Wiring: ESP32 UART2 (RX=16, TX=17) to a half-duplex TTL serial-bus servo driver board (such as
 * Waveshare Bus Servo Adapter A / FE-URT-1) at 1 000 000 baud, bus V+ powered from a SEPARATE
 * 7.4 V (2S) or 12 V (3S) supply sized for the servos' summed current, and ONLY GND shared with
 * the ESP32. Never power bus servos from USB 5 V.
 *
 * Library: SCServo (SMS_STS.h) for Feetech STS3215 / STS-series 12-bit serial bus servos.
 */
#include <Arduino.h>
#include <SCServo.h>

static const char* PROTOCOL = "oshal-animatronics/1";
static const char* BOARD = "serial-bus";
static const uint8_t CHANNELS = 32;
static const uint32_t HOST_BAUD = 115200;
static const uint32_t BUS_BAUD = 1000000;
static const int BUS_RX_PIN = 16;
static const int BUS_TX_PIN = 17;
static const uint32_t WATCHDOG_MS = 3000;   // matches WATCHDOG_MS in engine/protocol.ts
static const uint16_t BUS_POS_MIN = 0;
static const uint16_t BUS_POS_MAX = 4095;
static const uint16_t MOVE_SPEED = 0;       // 0 = max speed; trajectory pacing comes from 50 Hz host frames
static const uint8_t MOVE_ACC = 50;

SMS_STS bus;
uint16_t minPos[254];
uint16_t maxPos[254];
bool activeId[254];
bool estopped = false;
uint32_t lastTrafficMs = 0;
char line[256];
size_t lineLen = 0;

static uint8_t checksumOf(const char* body, size_t len) {
  uint8_t x = 0;
  for (size_t i = 0; i < len; i++) x ^= (uint8_t)body[i];
  return x;
}

static void reply(const char* body) {
  uint8_t x = checksumOf(body, strlen(body));
  Serial.print(body); Serial.print('*');
  if (x < 16) Serial.print('0');
  Serial.print(x, HEX); Serial.print('\n');
}

static void replyOk(const char* ref) { char buf[64]; snprintf(buf, sizeof(buf), "OK %s", ref); reply(buf); }
static void replyErr(const char* ref, const char* reason) { char buf[128]; snprintf(buf, sizeof(buf), "ERR %s %s", ref, reason); reply(buf); }

static void torqueOffAll() {
  for (uint16_t id = 0; id < 254; id++) {
    if (activeId[id]) bus.EnableTorque((uint8_t)id, 0);
  }
}

static void writeBusWord(uint8_t id, uint16_t pos) {
  if (pos < minPos[id]) pos = minPos[id];
  if (pos > maxPos[id]) pos = maxPos[id];
  activeId[id] = true;
  bus.EnableTorque(id, 1);
  bus.WritePosEx(id, (s16)pos, MOVE_SPEED, MOVE_ACC);
}

// LB <id> <minPos> <maxPos>
static void handleBusLimits(char* args) {
  char* c = strtok(args, " "); char* lo = strtok(NULL, " "); char* hi = strtok(NULL, " ");
  if (!c || !lo || !hi) { replyErr("LB", "bus limits need id minPos maxPos"); return; }
  int id = atoi(c); long a = atol(lo); long b = atol(hi);
  if (id < 0 || id > 253 || a < BUS_POS_MIN || b > BUS_POS_MAX || a >= b) { replyErr("LB", "bad bus limits"); return; }
  minPos[id] = (uint16_t)a; maxPos[id] = (uint16_t)b; activeId[id] = true;
  char ref[16]; snprintf(ref, sizeof(ref), "LB %d", id); replyOk(ref);
}

// P <seq> [id=pos,id=pos,...]
static void handleBusFrame(char* args) {
  char* seq = strtok(args, " ");
  if (!seq) { replyErr("?", "bus frame needs a sequence number"); return; }
  if (estopped) { replyErr(seq, "estopped"); return; }
  char* pairs = strtok(NULL, " ");
  if (pairs) {
    char* item = strtok(pairs, ",");
    while (item) {
      char* eq = strchr(item, '=');
      if (!eq) { replyErr(seq, "bad bus position"); return; }
      *eq = '\0';
      int id = atoi(item); long pos = atol(eq + 1);
      if (id < 0 || id > 253) { replyErr(seq, "bus id out of range"); return; }
      if (pos < BUS_POS_MIN || pos > BUS_POS_MAX) { replyErr(seq, "bus position out of range"); return; }
      writeBusWord((uint8_t)id, (uint16_t)pos);
      item = strtok(NULL, ",");
    }
  }
  replyOk(seq);
}

static bool appendReading(char* out, size_t cap, size_t* used, uint8_t id) {
  if (bus.FeedBack(id) < 0) return false;
  int pos = bus.ReadPos(-1);
  int rawLoad = bus.ReadLoad(-1);     // Feetech signed load in 0.1% steps (-1000..1000)
  int tempC = bus.ReadTemper(-1);
  if (pos < BUS_POS_MIN) pos = BUS_POS_MIN;
  if (pos > BUS_POS_MAX) pos = BUS_POS_MAX;
  float loadPct = (float)rawLoad / 10.0f;
  if (loadPct < -100.0f) loadPct = -100.0f;
  if (loadPct > 100.0f) loadPct = 100.0f;
  int n = snprintf(out + *used, cap - *used, "%s%u=%d:%.1f:%d", *used > 6 ? "," : "", id, pos, loadPct, tempC);
  if (n <= 0 || *used + (size_t)n >= cap) return false;
  *used += (size_t)n;
  return true;
}

// S [id,id,...] -> STATE id=pos:load:temp,...*XX
static void handleQueryState(char* args) {
  char buf[240];
  size_t used = (size_t)snprintf(buf, sizeof(buf), "STATE ");
  uint8_t count = 0;
  if (args && *args) {
    char* item = strtok(args, ",");
    while (item) {
      int id = atoi(item);
      if (id >= 0 && id <= 253 && appendReading(buf, sizeof(buf), &used, (uint8_t)id)) count++;
      item = strtok(NULL, ",");
    }
  } else {
    for (uint16_t id = 0; id < 254; id++) {
      if (activeId[id] && appendReading(buf, sizeof(buf), &used, (uint8_t)id)) count++;
    }
  }
  if (count == 0) { replyErr("S", "no bus servos responded"); return; }
  reply(buf);
}

static void handleLine(char* text, size_t len) {
  if (len < 3 || text[len - 3] != '*') { replyErr("?", "missing checksum"); return; }
  uint8_t want = (uint8_t)strtol(text + len - 2, NULL, 16);
  text[len - 3] = '\0';
  if (checksumOf(text, len - 3) != want) { replyErr("?", "bad checksum"); return; }
  lastTrafficMs = millis();
  if (strncmp(text, "LB ", 3) == 0) { handleBusLimits(text + 3); return; }
  char verb = text[0];
  char* args = (len - 3 > 1) ? text + 2 : NULL;
  switch (verb) {
    case 'H': { char buf[96]; snprintf(buf, sizeof(buf), "HELLO %s board=%s channels=%u", PROTOCOL, BOARD, CHANNELS); reply(buf); break; }
    case 'P': if (args) handleBusFrame(args); else replyErr("?", "bus frame needs a sequence number"); break;
    case 'S': handleQueryState(args); break;
    case 'E': estopped = true; torqueOffAll(); reply("ESTOP"); break;
    case 'R': estopped = false; replyOk("R"); break;
    default: replyErr("?", "unknown message");
  }
}

void setup() {
  Serial.begin(HOST_BAUD);
  Serial2.begin(BUS_BAUD, SERIAL_8N1, BUS_RX_PIN, BUS_TX_PIN);
  bus.pSerial = &Serial2;
  for (uint16_t id = 0; id < 254; id++) { minPos[id] = BUS_POS_MIN; maxPos[id] = BUS_POS_MAX; activeId[id] = false; }
  lastTrafficMs = millis();
}

void loop() {
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\n') {
      if (lineLen > 0) { line[lineLen] = '\0'; handleLine(line, lineLen); }
      lineLen = 0;
    } else if (ch != '\r' && lineLen < sizeof(line) - 1) {
      line[lineLen++] = ch;
    } else if (lineLen >= sizeof(line) - 1) {
      lineLen = 0; replyErr("?", "line too long");
    }
  }
  if (!estopped && millis() - lastTrafficMs > WATCHDOG_MS) { torqueOffAll(); lastTrafficMs = millis(); }
}
