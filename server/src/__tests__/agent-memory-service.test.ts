import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentMemoryService } from "../services/agent-memory.js";

const svc = agentMemoryService();

describe("agentMemoryService", () => {
  let tmpDir: string;
  let agentId: string;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pcmem-"));
    agentId = path.basename(tmpDir);
  });

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  // We test the service's path validation and file reading via a real temp dir.
  // We can't easily override resolveDefaultAgentWorkspaceDir, so we test the
  // readFile path validation by checking that forbidden paths throw.

  describe("readFile path validation", () => {
    it("rejects paths outside allowed roots", async () => {
      const agent = { id: agentId, companyId: "c1" };
      await expect(svc.readFile(agent, "secret.txt")).rejects.toThrow(/outside the allowed memory roots/);
    });

    it("rejects traversal paths", async () => {
      const agent = { id: agentId, companyId: "c1" };
      await expect(svc.readFile(agent, "../../../etc/passwd")).rejects.toThrow(/escapes allowed memory area/);
    });

    it("rejects memory/../secret traversal", async () => {
      const agent = { id: agentId, companyId: "c1" };
      await expect(svc.readFile(agent, "memory/../secret.txt")).rejects.toThrow(/outside the allowed memory roots/);
    });

    it("accepts MEMORY.md path", async () => {
      const agent = { id: agentId, companyId: "c1" };
      // Will fail with "not found" rather than "forbidden", meaning path validation passed
      await expect(svc.readFile(agent, "MEMORY.md")).rejects.toThrow(/not found/i);
    });

    it("accepts memory/ subdirectory paths", async () => {
      const agent = { id: agentId, companyId: "c1" };
      await expect(svc.readFile(agent, "memory/test.md")).rejects.toThrow(/not found/i);
    });

    it("accepts life/ subdirectory paths", async () => {
      const agent = { id: agentId, companyId: "c1" };
      await expect(svc.readFile(agent, "life/test.md")).rejects.toThrow(/not found/i);
    });
  });
});
