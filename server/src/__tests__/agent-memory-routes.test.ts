import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { agentRoutes } from "../routes/agents.js";
import { errorHandler } from "../middleware/index.js";

const mockAgentService = vi.hoisted(() => ({
  getById: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  resolveByReference: vi.fn(),
}));

const mockAccessService = vi.hoisted(() => ({
  canUser: vi.fn(),
  hasPermission: vi.fn(),
  getMembership: vi.fn(),
  listPrincipalGrants: vi.fn(),
  ensureMembership: vi.fn(),
  setPrincipalPermission: vi.fn(),
}));

const mockApprovalService = vi.hoisted(() => ({
  create: vi.fn(),
}));
const mockBudgetService = vi.hoisted(() => ({}));
const mockHeartbeatService = vi.hoisted(() => ({}));
const mockIssueApprovalService = vi.hoisted(() => ({
  linkManyForApproval: vi.fn(),
}));
const mockWorkspaceOperationService = vi.hoisted(() => ({}));
const mockAgentInstructionsService = vi.hoisted(() => ({
  getBundle: vi.fn(),
  readFile: vi.fn(),
  updateBundle: vi.fn(),
  writeFile: vi.fn(),
  deleteFile: vi.fn(),
  exportFiles: vi.fn(),
  ensureManagedBundle: vi.fn(),
  materializeManagedBundle: vi.fn(),
}));

const mockAgentMemoryService = vi.hoisted(() => ({
  getTree: vi.fn(),
  readFile: vi.fn(),
}));

const mockCompanySkillService = vi.hoisted(() => ({
  listRuntimeSkillEntries: vi.fn(),
  resolveRequestedSkillKeys: vi.fn(),
}));

const mockSecretService = vi.hoisted(() => ({
  resolveAdapterConfigForRuntime: vi.fn(),
  normalizeAdapterConfigForPersistence: vi.fn(async (_companyId: string, config: Record<string, unknown>) => config),
}));

const mockLogActivity = vi.hoisted(() => vi.fn());
const mockTrackAgentCreated = vi.hoisted(() => vi.fn());
const mockGetTelemetryClient = vi.hoisted(() => vi.fn());

vi.mock("@paperclipai/shared/telemetry", () => ({
  trackAgentCreated: mockTrackAgentCreated,
  trackErrorHandlerCrash: vi.fn(),
}));

vi.mock("../telemetry.js", () => ({
  getTelemetryClient: mockGetTelemetryClient,
}));

vi.mock("../services/index.js", () => ({
  agentService: () => mockAgentService,
  agentInstructionsService: () => mockAgentInstructionsService,
  agentMemoryService: () => mockAgentMemoryService,
  accessService: () => mockAccessService,
  approvalService: () => mockApprovalService,
  companySkillService: () => mockCompanySkillService,
  budgetService: () => mockBudgetService,
  heartbeatService: () => mockHeartbeatService,
  issueApprovalService: () => mockIssueApprovalService,
  issueService: () => ({}),
  logActivity: mockLogActivity,
  secretService: () => mockSecretService,
  syncInstructionsBundleConfigFromFilePath: vi.fn((_agent: unknown, config: unknown) => config),
  workspaceOperationService: () => mockWorkspaceOperationService,
}));

vi.mock("../adapters/index.js", () => ({
  findServerAdapter: vi.fn(() => ({})),
  findActiveServerAdapter: vi.fn(() => ({})),
  listAdapterModels: vi.fn(),
  detectAdapterModel: vi.fn(),
}));

function createDb() {
  return {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => [
          {
            id: "company-1",
            requireBoardApprovalForNewAgents: false,
          },
        ]),
      })),
    })),
  };
}

function createApp(db: Record<string, unknown> = createDb()) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).actor = {
      type: "board",
      userId: "local-board",
      companyIds: ["company-1"],
      source: "local_implicit",
      isInstanceAdmin: false,
    };
    next();
  });
  app.use("/api", agentRoutes(db as any));
  app.use(errorHandler);
  return app;
}

const AGENT = {
  id: "11111111-1111-4111-8111-111111111111",
  companyId: "company-1",
  name: "Agent",
  role: "engineer",
  title: "Engineer",
  status: "active",
  reportsTo: null,
  capabilities: null,
  adapterType: "claude_local",
  adapterConfig: {},
  runtimeConfig: {},
  permissions: null,
  updatedAt: new Date(),
};

describe("agent memory routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockGetTelemetryClient.mockReturnValue({ track: vi.fn() });
    mockAgentService.resolveByReference.mockResolvedValue({
      ambiguous: false,
      agent: AGENT,
    });
  });

  describe("GET /agents/:id/memory", () => {
    it("returns memory tree for existing agent", async () => {
      const tree = {
        agentId: AGENT.id,
        agentHome: "/home/test/.paperclip/workspaces/" + AGENT.id,
        files: [
          { path: "MEMORY.md", size: 512, language: "markdown" },
          { path: "memory/user_role.md", size: 256, language: "markdown" },
        ],
      };
      mockAgentService.getById.mockResolvedValue(AGENT);
      mockAgentMemoryService.getTree.mockResolvedValue(tree);

      const app = createApp();
      const res = await request(app).get(`/api/agents/${AGENT.id}/memory`);

      expect(res.status).toBe(200);
      expect(res.body.agentId).toBe(AGENT.id);
      expect(res.body.agentHome).toBeTruthy();
      expect(res.body.files).toHaveLength(2);
      expect(mockAgentMemoryService.getTree).toHaveBeenCalledWith(AGENT);
    });

    it("returns 404 for non-existent agent", async () => {
      mockAgentService.getById.mockResolvedValue(null);

      const app = createApp();
      const res = await request(app).get("/api/agents/00000000-0000-4000-8000-000000000000/memory");

      expect(res.status).toBe(404);
    });
  });

  describe("GET /agents/:id/memory/file", () => {
    it("returns file content for valid path", async () => {
      const detail = {
        path: "MEMORY.md",
        size: 512,
        language: "markdown",
        content: "# Memory Index\n- [Role](memory/user_role.md)",
      };
      mockAgentService.getById.mockResolvedValue(AGENT);
      mockAgentMemoryService.readFile.mockResolvedValue(detail);

      const app = createApp();
      const res = await request(app)
        .get(`/api/agents/${AGENT.id}/memory/file`)
        .query({ path: "MEMORY.md" });

      expect(res.status).toBe(200);
      expect(res.body.content).toContain("Memory Index");
      expect(mockAgentMemoryService.readFile).toHaveBeenCalledWith(AGENT, "MEMORY.md");
    });

    it("returns 422 when path query param is missing", async () => {
      mockAgentService.getById.mockResolvedValue(AGENT);

      const app = createApp();
      const res = await request(app).get(`/api/agents/${AGENT.id}/memory/file`);

      expect(res.status).toBe(422);
    });

    it("returns 404 for non-existent agent", async () => {
      mockAgentService.getById.mockResolvedValue(null);

      const app = createApp();
      const res = await request(app)
        .get("/api/agents/00000000-0000-4000-8000-000000000000/memory/file")
        .query({ path: "MEMORY.md" });

      expect(res.status).toBe(404);
    });
  });
});
