// Replay real archived and fresh recordings without rewriting test/fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fromRecording } from "../src/adapters/recording.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const pins = read(join(root, "package.json")).devDependencies;
assert(Number(process.versions.node.split(".")[0]) >= 22, "The development producer requires Node 22 or later");

function replay(directory, version) {
  const fixture = (kind) => read(join(directory, "test", "fixtures", `recording.${kind}.json`));
  const envelope = fixture("envelope");
  assert.equal(envelope.producer.agentfootprintVersion, version);
  const trace = fromRecording(envelope);
  assert.deepEqual(trace, fromRecording(envelope.recording));
  const beat = (kind, tool) => trace.steps.find((step) => step.kind === kind && step.tool === tool);
  assert.equal(trace.steps[0].cost, undefined);
  const ask = beat("ask", "walk_graph");
  assert.equal(ask.brainSource, "model");
  assert.deepEqual(ask.activity.map((event) => event.payload.hop),
    ["api-gateway", "checkout", "pricing", "catalog", "inventory"]);
  assert.equal(beat("return", "escalation-runbook").replyType, "instruction");
  const failure = beat("return", "page_oncall");
  assert.equal(failure.brainSource, "framework");
  assert.equal(failure.error, "pager gateway unreachable (503)");
  assert.match(beat("answer").brain, /pager gateway is down/);
  assert.equal(fromRecording(fixture("bare")).steps.filter((step) => step.kind === "answer").length, 2);
  console.log("Verified envelope and bare multi-turn replay", envelope.producer);
}

replay(root, "9.52.0");
for (const name of ["agentfootprint", "footprintjs", "foottrace"]) {
  assert.equal(read(join(root, "node_modules", name, "package.json")).version, pins[name], name);
}

// The original generator writes relative to itself. Keep its copy below the
// checkout so it resolves the same development dependencies as npm run fixtures.
const scratch = mkdtempSync(join(root, ".recording-check-"));
try {
  const generator = "scripts/gen-recording-fixture.mjs";
  mkdirSync(join(scratch, "scripts"));
  copyFileSync(join(root, generator), join(scratch, generator));
  execFileSync(process.execPath, [generator], {
    cwd: scratch,
    env: { HOME: scratch, TMPDIR: scratch, AWS_EC2_METADATA_DISABLED: "true" },
    stdio: ["ignore", "ignore", "inherit"],
    timeout: 30000,
  });
  replay(scratch, pins.agentfootprint);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
