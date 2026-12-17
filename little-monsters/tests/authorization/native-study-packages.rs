#![cfg(target_os = "linux")]
use axum::{body::Body, http::Request};
use control::{Credential, DataScope, Entry, EntryKind, Outcome, Statement, Write};
use http_body_util::BodyExt;
use inference::Provider;
use kernel_types::{BrainRecord, BrainRung, ModelId, PackageId, PrincipalId, ProviderId, Tier};
use oshald::{config::Config, Installation};
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tower::ServiceExt;
const SCHOOL: &str = "00000000-0000-4000-8000-00000000d001";
struct Fixture { root: PathBuf }
fn copy_tree(source: &Path, target: &Path) {
    std::fs::create_dir_all(target).unwrap();
    for entry in std::fs::read_dir(source).unwrap() {
        let entry = entry.unwrap(); let dest = target.join(entry.file_name());
        if entry.file_type().unwrap().is_dir() { copy_tree(&entry.path(), &dest); } else { std::fs::copy(entry.path(), dest).unwrap(); }
    }
}
fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = entry.path(); if p.is_dir() { out.extend(walk(&p)); } else { out.push(p); }
    }
    out
}
/// A learner row with every NOT NULL column the full migration set declares, as provisioning writes it.
fn student_row(id: &str, subject: &str, issuer: &str, role: &str, name: &str) -> Value {
    json!({"student_id":id,"external_id":subject,"external_issuer":issuer,"tenant_id":SCHOOL,"role":role,"name":name,"email":null,
        "xp":0,"level":1,"streak_days":0,"metadata":{},"created_at":"2026-12-14T00:00:00Z","updated_at":"2026-12-14T00:00:00Z"})
}
fn source() -> PathBuf { PathBuf::from(std::env::var_os("OSHAL_LM_PACKAGE_SOURCE").expect("package source")) }
impl Fixture {
    fn new() -> Self {
        let source = source();
        let root = std::env::temp_dir().join(format!("lm-native-study-{}", PrincipalId::generate()));
        let app = root.join("apps/little-monsters");
        for dir in ["routes", "personas", "storage", "data"] { copy_tree(&source.join(dir), &app.join(dir)); }
        // The installed shape of the tables crossed, then the migration under test (native-prep does the same for 039-041).
        std::fs::create_dir_all(app.join("migrations")).unwrap();
        std::fs::copy(source.join("tests/authorization/native-study-base.sql"), app.join("migrations/fixture.sql")).unwrap();
        std::fs::copy(source.join("migrations/045-study-packages.sql"), app.join("migrations/045-study-packages.sql")).unwrap();
        std::fs::create_dir_all(app.join("tools")).unwrap();
        std::fs::copy(source.join("tools/code-drills.js"), app.join("tools/code-drills.js")).unwrap();
        std::fs::copy(source.join("authorization.yaml"), app.join("authorization.yaml")).unwrap();
        // The production routers this proof crosses; the lecture, office and voice surfaces need runtimes this host does not start.
        std::fs::write(app.join("routes/fixture.js"), "exports.createFixtureRoutes = ctx => { try { const express = require('express'); \
            require('./education-authorization').registerEducationAuthorization(ctx); const router = express.Router(); \
            for (const [m, f] of [['class-routes','createEducationClassRoutes'],['materials-routes','createEducationMaterialsRoutes'],['study-routes','createEducationStudyRoutes'],\
            ['progress-routes','createEducationProgressRoutes'],['study-package-routes','createEducationStudyPackageRoutes']]) router.use(require('./education-' + m)[f](ctx)); \
            return router; } catch (e) { require('fs').writeFileSync(require('path').join(process.env.OSHAL_PACKAGE_DATA_DIR || '/tmp', 'fixture-error.txt'), String(e && e.stack || e)); throw e; } };").unwrap();
        let manifest: Value = serde_yaml::from_str(&std::fs::read_to_string(source.join("oshal-app.yaml")).unwrap()).unwrap();
        let tools: Vec<_> = manifest["tools"].as_array().unwrap().iter()
            .filter(|t| { let n = t["name"].as_str().unwrap_or(""); n.starts_with("lm-code-drill") || n == "lm-study-package-progress" }).cloned().collect();
        assert_eq!(tools.len(), 4, "the four study tools are declared");
        let mut uses: Vec<Value> = manifest["uses"].as_array().unwrap().clone();
        uses.extend([json!("store.read"), json!("store.write")]);
        let tutor = manifest["bots"].as_array().unwrap().iter().find(|b| b["name"] == "class-tutor").unwrap().clone();
        std::fs::write(app.join("oshal-app.yaml"), json!({"name":"little-monsters","version":manifest["version"],"lastingStorage":true,
            "uses":uses,"migrations":["migrations/fixture.sql","migrations/045-study-packages.sql"],
            "tools":tools,"bots":[tutor],"authorization":{"version":1,"catalog":"authorization.yaml"},"artifacts":manifest["artifacts"],
            "routes":[{"module":"routes/fixture.js","factory":"createFixtureRoutes","mountPath":"/api/education"},
                {"module":"routes/education-study-package-routes.js","factory":"createLittleMonstersStudyPackageRoutes","mountPath":"/api/little-monsters/study-packages"}]}).to_string()).unwrap();
        packages::load_app_manifest(&app.join("oshal-app.yaml")).expect("fixture manifest parses").to_sdk_manifest().expect("fixture manifest validates");
        for (key, part) in [("OSHAL_APPLICATIONS_DIR","apps"),("OSHAL_APP_PRIVATE_DIR","private"),("OSHAL_COMPANION_ARTIFACT_DIR","artifacts"),("OSHAL_PACKAGE_DATA_DIR","package-data")] {
            std::env::set_var(key, root.join(part));
        }
        Self { root }
    }
}
impl Drop for Fixture { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.root); } }
async fn send(inst: &Installation, req: Request<Body>) -> (u16, Value, Vec<u8>) {
    let response = inst.router().oneshot(req).await.unwrap(); let status = response.status().as_u16();
    let bytes = response.into_body().collect().await.unwrap().to_bytes().to_vec();
    let value = serde_json::from_slice(&bytes).unwrap_or_else(|_| json!({"text": String::from_utf8_lossy(&bytes[..bytes.len().min(400)])}));
    if status >= 500 { eprintln!("fixture route: {value}"); }
    (status, value, bytes)
}
async fn request(inst: &Installation, token: &str, method: &str, path: &str, body: Value) -> (u16, Value) {
    let req = Request::builder().method(method).uri(path).header("authorization", format!("Bearer {token}"))
        .header("content-type", "application/json").header("x-oshal-user-sub", "forged-person")
        .body(if body.is_null() { Body::empty() } else { Body::from(body.to_string()) }).unwrap();
    let (status, value, _) = send(inst, req).await; (status, value)
}
async fn multipart(inst: &Installation, token: &str, path: &str, file: &[u8]) -> (u16, Value) {
    let boundary = "lmstudyboundary7MA4YWxk";
    let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"package\"; filename=\"study-package.json\"\r\nContent-Type: application/json\r\n\r\n").into_bytes();
    body.extend_from_slice(file); body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let req = Request::builder().method("POST").uri(path).header("authorization", format!("Bearer {token}"))
        .header("content-type", format!("multipart/form-data; boundary={boundary}")).body(Body::from(body)).unwrap();
    let (status, value, _) = send(inst, req).await; (status, value)
}
#[derive(Debug, Default)]
struct Scripted { answers: Mutex<VecDeque<String>> }
#[async_trait::async_trait]
impl Provider for Scripted {
    fn id(&self) -> ProviderId { ProviderId::new("study-fixture-provider") }
    fn price(&self, _: &ModelId) -> Option<inference::Price> { Some(inference::Price::FREE) }
    async fn complete(&self, model: &ModelId, _: &inference::CompletionRequest) -> Result<inference::Completion, inference::ProviderError> {
        let text = self.answers.lock().unwrap().pop_front().ok_or_else(|| inference::ProviderError::Unavailable("Unexpected fixture inference call".into()))?;
        Ok(inference::Completion { model: model.clone(), text, usage: inference::Usage::default() })
    }
}
#[tokio::test]
async fn native_study_packages_make_private_classes_with_drills_quizzes_downloads_and_progress() {
    let dsn = std::env::var("OSHAL_TEST_POSTGRES").expect("explicit disposable PostgreSQL required");
    let pg: tokio_postgres::Config = dsn.parse().unwrap();
    assert!(pg.get_hosts().iter().all(|h| matches!(h, tokio_postgres::config::Host::Tcp(n) if n == "127.0.0.1" || n == "localhost")));
    assert!(!pg.get_ports().iter().any(|p| [5432, 55432, 55433, 55434, 55435, 55436, 55437, 55438].contains(p)));
    let (admin, connection) = pg.connect(tokio_postgres::NoTls).await.unwrap();
    tokio::spawn(async move { let _ = connection.await; });
    let name = format!("lm_native_study_{}", PrincipalId::generate().to_string().replace('-', ""));
    admin.batch_execute(&format!("CREATE DATABASE {name}")).await.unwrap();
    let separator = if dsn.starts_with("postgres:") || dsn.starts_with("postgresql:") { if dsn.contains('?') { "&" } else { "?" } } else { " " };
    let config = Config { postgres: Some(format!("{dsn}{separator}dbname={name}")), deployment: kernel_types::Deployment::Home, ..Config::for_tests() };
    let proof = tokio::spawn(async move { verify(config).await; }).await;
    admin.batch_execute(&format!("DROP DATABASE {name} WITH (FORCE)")).await.unwrap();
    proof.expect("native study package proof after owned database cleanup");
}
async fn setup(inst: &mut Installation, fixture: &Fixture) -> Arc<Scripted> {
    let model = Arc::new(Scripted::default());
    inst.inference.register(model.clone());
    inst.inference.set_fleet_default(BrainRecord { rung: BrainRung::FleetDefault, provider: model.id(), model: ModelId::new("study-fixture-model") });
    inst.inference.set_failover_mesh(Vec::new());
    inst.host_services = Arc::new(oshald::host_services::InstallationHostServices::new(inst.notifier.clone(), inst.intents.clone())
        .with_bot_execution(inst.bots.clone(), Arc::new(inst.inference.clone())).with_package_tools(inst.loader.clone()));
    { let loader = inst.loader.lock().await; let package = loader.get(&PackageId::new("little-monsters")).expect("fixture package installed"); assert!(package.is_serving(), "package rejections: {:?}", package.rejections); }
    let alice = inst.enrol_person("alice", "study-alice", Tier::Admin).await.unwrap();
    let bob = inst.enrol_person("bob", "study-bob", Tier::Admin).await.unwrap();
    let operator = inst.enrol_person("operator", "study-operator", Tier::Admin).await.unwrap();
    for person in [&alice, &bob, &operator] { inst.grants.grant(person.id, PackageId::new("little-monsters"), Tier::Editor).await.unwrap(); }
    for (person, role) in [(&alice, "student"), (&bob, "student"), (&operator, "admin")] {
        let token = Config::for_tests().admin_token;
        let (_, catalog) = request(inst, &token, "GET", "/api/authorization/composites", Value::Null).await;
        let mut body = json!({"target":person.id,"assignment_id":format!("study-{}",person.id),"action":"assign","expected_revision":catalog["revision"],"selection":{"kind":"granular","app":"little-monsters","role":role},"reason":"Isolated study package proof","idempotency_key":format!("study-{}",person.id)});
        let (status, preview) = request(inst, &token, "POST", "/api/authorization/composites/preview", body.clone()).await; assert_eq!(status, 200, "role preview: {preview}");
        body["expected_plan_revision"] = preview["plan_revision"].clone();
        let (status, assigned) = request(inst, &token, "POST", "/api/authorization/composites/apply", body).await; assert_eq!(status, 200, "role assignment: {assigned}");
    }
    let setup = inst.kernel.admit::<Write>(Entry::kernel(EntryKind::Cli, Credential::Bearer("alice".into()))).await.unwrap();
    let mut policy: Value = serde_json::from_slice(&std::fs::read(fixture.root.join("apps/little-monsters/storage/relationships.json")).unwrap()).unwrap();
    policy["provisioning_tenant"] = json!(SCHOOL);
    setup.store(DataScope::Tenant).await.unwrap().execute(Statement::upsert("pkg:little-monsters:__sql_policy", "active", policy)).await.unwrap();
    setup.store(DataScope::Tenant).await.unwrap().execute(Statement::upsert("pkg:little-monsters:lm_students", operator.id.to_string(), student_row(&operator.id.to_string(), &operator.subject.to_string(), &operator.issuer.to_string(), "admin", "Fixture operator"))).await.unwrap();
    setup.finish(Outcome::Ok);
    let (status, schema) = request(inst, "operator", "POST", "/packages/little-monsters/schema", json!({})).await;
    if status != 200 {
        for found in walk(&fixture.root) { if found.ends_with("fixture-error.txt") { eprintln!("fixture error: {}", std::fs::read_to_string(&found).unwrap_or_default()); } }
    }
    assert_eq!(status, 200, "schema: {schema}"); assert_eq!(schema["complete"], true, "schema: {schema}");
    let ctx = inst.kernel.admit::<Write>(Entry::kernel(EntryKind::Cli, Credential::Bearer("alice".into()))).await.unwrap();
    let store = ctx.store(DataScope::Tenant).await.unwrap();
    store.execute(Statement::upsert("pkg:little-monsters:lm_tenants", SCHOOL, json!({"tenant_id":SCHOOL,"slug":"default","name":"Fixture school","created_at":"2026-12-14T00:00:00Z"}))).await.unwrap();
    for person in [&alice, &bob] { let id = person.id.to_string(); store.execute(Statement::upsert("pkg:little-monsters:lm_students", &id,
        student_row(&id, &person.subject.to_string(), &person.issuer.to_string(), "student", "Fixture student"))).await.unwrap(); }
    ctx.finish(Outcome::Ok);
    model
}
/// A package past the 512 KiB JSON body: long notes and a 1.5 MiB download, sent as a multipart file.
fn large_package() -> (Vec<u8>, Vec<u8>) {
    let download: Vec<u8> = (0..1_536_000u32).map(|i| (i % 251) as u8).collect();
    let topics: Vec<Value> = (0..8).map(|i| json!({"id":format!("t{i}"),"title":format!("Topic {i}"),"notes":"Notes line for the large proof.\n".repeat(1000),
        "flashcards":[{"front":format!("Front {i}"),"back":"Back"}],"quiz":[],"drills":[]})).collect();
    use base64::Engine;
    let pkg = json!({"version":1,"source":{"app":"study-fixture","ref":"test:large"},"class":{"title":"Large study package","audience":"student"},
        "topics":topics,"downloads":[{"name":"lab.bin","mediaType":"application/octet-stream","contentBase64":base64::engine::general_purpose::STANDARD.encode(&download)}],"schedule":[]});
    (pkg.to_string().into_bytes(), download)
}
async fn verify(config: Config) {
    let fixture = Fixture::new(); let mut inst = Installation::start(&config).await.unwrap();
    let model = setup(&mut inst, &fixture).await;
    // The fixture is a CommonJS module (code, not a data file in the published catalog); node prints it as JSON.
    let printed = std::process::Command::new("node").arg("-e").arg("process.stdout.write(JSON.stringify(require(process.argv[1])))")
        .arg(source().join("tests/fixtures/study-package-small.cjs")).output().expect("node prints the fixture package");
    let small: Value = serde_json::from_slice(&printed.stdout).unwrap();
    let (status, first) = request(&inst, "alice", "POST", "/api/education/study-packages/import", small.clone()).await;
    assert_eq!(status, 201, "import: {first}");
    let class_id = first["classId"].as_str().unwrap().to_owned();
    assert_eq!(first["classUrl"], format!("/api/education/class?classId={class_id}"));
    assert_eq!((first["topics"].as_i64(), first["drills"].as_i64(), first["downloads"].as_i64(), first["reminders"].as_i64()), (Some(2), Some(2), Some(1), Some(1)));
    let (status, again) = request(&inst, "alice", "POST", "/api/education/study-packages/import", small.clone()).await;
    assert_eq!(status, 200, "re-send: {again}"); assert_eq!(again["classId"], first["classId"]); assert_eq!(again["revision"], 2);
    let (_, classes) = request(&inst, "alice", "GET", "/api/education/classes", Value::Null).await;
    assert_eq!(classes["classes"].as_array().unwrap().iter().filter(|c| c["name"] == "Study package test class").count(), 1, "one class per source.ref: {classes}");
    let (_, info) = request(&inst, "alice", "GET", &format!("/api/education/classes/{class_id}/info"), Value::Null).await;
    assert_eq!(info["metadata"]["audience"], "adult"); assert_eq!(info["published"], false);
    // Refused whole, with its problems; nothing written.
    let mut bad = small.clone(); bad["topics"][0]["sources"][0]["url"] = json!("http://example.com"); bad["source"]["ref"] = json!("test:bad");
    let (status, refused) = request(&inst, "alice", "POST", "/api/education/study-packages/import", bad).await;
    assert_eq!(status, 400, "refusal: {refused}"); assert_eq!(refused["problems"][0]["path"], "topics[0].sources[0].url");
    assert_eq!(request(&inst, "alice", "GET", "/api/education/study-packages/progress?ref=test:bad", Value::Null).await.0, 404);
    // The class page's plan; another student sees none of it.
    let (status, view) = request(&inst, "alice", "GET", &format!("/api/education/study-packages/class?classId={class_id}"), Value::Null).await;
    assert_eq!(status, 200, "view: {view}");
    let topic = view["topics"][0]["topicId"].as_str().unwrap().to_owned();
    let drill = view["topics"][0]["drills"][0]["drillId"].as_str().unwrap().to_owned();
    assert!(view["topics"][0]["drills"][0].get("answer").is_none(), "the plan carries no model answers");
    for path in [format!("/api/education/study-packages/class?classId={class_id}"), format!("/api/education/study-packages/drills/{drill}"),
        "/api/education/study-packages/progress?ref=test:study-package".to_owned()] {
        let (status, body) = request(&inst, "bob", "GET", &path, Value::Null).await; assert_eq!(status, 404, "bob read {path}: {body}");
    }
    let (status, other) = request(&inst, "bob", "POST", "/api/education/study-packages/import", small.clone()).await;
    assert_eq!(status, 201, "bob's own send: {other}"); assert_ne!(other["classId"], first["classId"], "bob gets his own class");
    // A stored quiz graded by the server, a topic studied and a drill done.
    let (status, quiz) = request(&inst, "alice", "POST", &format!("/api/education/study-packages/topics/{topic}/quiz"), json!({})).await;
    assert_eq!(status, 201, "quiz: {quiz}"); assert!(quiz["questions"][0].get("correctIndex").is_none());
    let (status, graded) = request(&inst, "alice", "POST", "/api/education/quiz-results", json!({"attemptId":quiz["attemptId"],"answers":[2,1]})).await;
    assert_eq!(status, 201, "grade: {graded}"); assert_eq!(graded["scorePercent"], 50);
    assert_eq!(request(&inst, "alice", "POST", &format!("/api/education/study-packages/topics/{topic}/studied"), json!({})).await.0, 200);
    let (_, answer) = request(&inst, "alice", "GET", &format!("/api/education/study-packages/drills/{drill}"), Value::Null).await;
    assert_eq!(answer["check"]["kind"], "js-tests"); assert!(answer["answer"].as_str().unwrap().contains("n * 2"));
    let (_, done) = request(&inst, "alice", "POST", &format!("/api/education/study-packages/drills/{drill}/done"), json!({"result":"passed"})).await;
    assert_eq!(done["recorded"], true, "drill done: {done}"); assert_eq!(done["xpAwarded"], 25);
    let (_, progress) = request(&inst, "alice", "GET", "/api/education/study-packages/progress?ref=test:study-package", Value::Null).await;
    let p = &progress["topics"][0]["progress"];
    assert_eq!((p["studied"].clone(), p["quiz"]["bestScore"].clone(), p["drills"]["passed"].clone()), (json!(true), json!(50), json!(1)), "progress: {progress}");
    // The kernel's own Send to menu lists the action under the application's path.
    let (status, menu) = request(&inst, "alice", "GET", "/api/artifacts/actions?type=application/json", Value::Null).await;
    assert_eq!(status, 200, "menu: {menu}");
    let action = menu["actions"].as_array().unwrap().iter().find(|a| a["app"] == "little-monsters" && a["id"] == "study-package-import").cloned();
    assert_eq!(action.as_ref().map(|a| a["endpoint"].clone()), Some(json!("/api/little-monsters/study-packages/import")), "menu: {menu}");
    // A resend through that endpoint merges: it names one topic again and adds one, with no downloads and no blocks.
    let resend = json!({"version":1,"source":{"app":"career-hunter","ref":"test:study-package"},"class":{"title":"Study package test class"},
        "topics":[{"id":"sql-basics","title":"SQL basics, again","notes":"GROUP BY groups rows.","flashcards":[{"front":"What groups rows?","back":"GROUP BY"}]},
                  {"id":"extra","title":"Extra topic","notes":"Added by the resend."}],
        // One block the class already has (same start and title) and one it does not.
        "schedule":[{"startsAt":"2027-01-14T15:00:00Z","minutes":45,"title":"Study package test: JavaScript basics"},
                    {"startsAt":"2027-01-15T15:00:00Z","minutes":30,"title":"Rehearse out loud"}]});
    let (status, merged) = request(&inst, "alice", "POST", "/api/little-monsters/study-packages/import", resend).await;
    assert_eq!(status, 200, "merge: {merged}");
    assert_eq!((merged["classId"].clone(), merged["topics"].clone(), merged["topicsKept"].clone(), merged["downloads"].clone(), merged["reminders"].clone()),
        (first["classId"].clone(), json!(3), json!(1), json!(1), json!(2)), "merge: {merged}");
    let (_, after) = request(&inst, "alice", "GET", &format!("/api/education/study-packages/class?classId={class_id}"), Value::Null).await;
    let titles: Vec<_> = after["topics"].as_array().unwrap().iter().map(|t| t["title"].as_str().unwrap().to_owned()).collect();
    assert_eq!(titles, ["JavaScript basics", "SQL basics, again", "Extra topic"], "merged order: {after}");
    assert_eq!(after["topics"][0]["topicId"], view["topics"][0]["topicId"], "the kept topic is the same topic");
    assert_eq!(after["topics"][0]["drills"][0]["drillId"], json!(drill), "its drill keeps its id");
    let kept = &after["topics"][0]["progress"];
    assert_eq!((kept["studied"].clone(), kept["quiz"]["bestScore"].clone(), kept["drills"]["passed"].clone()), (json!(true), json!(50), json!(1)), "kept progress: {after}");
    assert_eq!(after["topics"][1]["drills"].as_array().unwrap().len(), 0, "the resent topic is replaced whole");
    assert_eq!(after["downloads"].as_array().unwrap().len(), 1, "the download the resend did not name stays");
    assert_eq!((after["audience"].clone(), after["dueAt"].clone(), after["schedule"].as_array().unwrap().len()), (json!("adult"), view["dueAt"].clone(), 2), "kept class fields and merged blocks: {after}");
    // A download streams back from lasting storage; the notes PDF answers.
    let download = view["downloads"][0]["url"].as_str().unwrap().to_owned();
    let (status, _, bytes) = send(&inst, Request::builder().uri(&download).header("authorization", "Bearer alice").body(Body::empty()).unwrap()).await;
    assert_eq!(status, 200); assert_eq!(bytes, b"double(n) returns n * 2\n");
    let (status, _, pdf) = send(&inst, Request::builder().uri(format!("/api/education/study-packages/notes-pdf?classId={class_id}")).header("authorization", "Bearer alice").body(Body::empty()).unwrap()).await;
    assert_eq!(status, 200); assert!(pdf.starts_with(b"%PDF-"));
    // Larger than the kernel's JSON body: the multipart file is the way in, and a 1.5 MiB download comes back whole.
    let (large, expected) = large_package();
    assert!(large.len() > 512 * 1024);
    let (status, big) = multipart(&inst, "alice", "/api/education/study-packages/import", &large).await;
    assert_eq!(status, 201, "multipart import: {big}");
    let (_, big_view) = request(&inst, "alice", "GET", &format!("/api/education/study-packages/class?classId={}", big["classId"].as_str().unwrap()), Value::Null).await;
    let (status, _, bytes) = send(&inst, Request::builder().uri(big_view["downloads"][0]["url"].as_str().unwrap()).header("authorization", "Bearer alice").body(Body::empty()).unwrap()).await;
    assert_eq!(status, 200); assert_eq!(bytes, expected, "the download streams back whole from lasting storage");
    // The four tools, run by the class tutor with Alice's authority.
    for (name, input) in [("lm-code-drills", json!({"classId":class_id})), ("lm-code-drill", json!({"drillId":drill})),
        ("lm-code-drill-done", json!({"drillId":drill,"result":"compared"})), ("lm-study-package-progress", json!({"ref":"test:study-package"}))] {
        model.answers.lock().unwrap().extend([format!("```tool_call\n{}\n```", json!({"tool":name,"arguments":input})), "Done.".to_owned()]);
        let (status, result) = request(&inst, "alice", "POST", "/api/swarm/bots/class-tutor/ask", json!({"message":format!("Please use {name} for my study class."),"sessionId":format!("study-{name}")})).await;
        assert_eq!(status, 200, "{name}: {result}");
        assert!(result["toolsUsed"].as_array().unwrap().iter().any(|t| t["tool"] == name), "{name} did not run: {result}");
        assert!(model.answers.lock().unwrap().is_empty(), "{name}: the tool result did not return to the tutor");
    }
}
