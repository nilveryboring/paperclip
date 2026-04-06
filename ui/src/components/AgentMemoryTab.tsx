import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Agent, AgentMemoryFileSummary } from "@paperclipai/shared";
import { agentsApi } from "../api/agents";
import { queryKeys } from "../lib/queryKeys";
import { useSidebar } from "../context/SidebarContext";
import { PackageFileTree, buildFileTree, type FileTreeNode } from "./PackageFileTree";
import { MarkdownBody } from "./MarkdownBody";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "../lib/utils";
import { ChevronLeft, Brain, FolderOpen } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AgentMemoryTab({
  agent,
  companyId,
}: {
  agent: Agent;
  companyId?: string;
}) {
  const { isMobile } = useSidebar();
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(new Set(["memory", "life"]));
  const [filePanelWidth, setFilePanelWidth] = useState(260);
  const containerRef = useRef<HTMLDivElement>(null);

  // Reset when agent changes
  useEffect(() => {
    setSelectedFile(null);
    setExpandedDirs(new Set(["memory", "life"]));
  }, [agent.id]);

  const { data: tree, isLoading: treeLoading } = useQuery({
    queryKey: queryKeys.agents.memoryTree(agent.id),
    queryFn: () => agentsApi.memoryTree(agent.id, companyId),
    enabled: Boolean(companyId),
  });

  const { data: fileDetail, isLoading: fileLoading } = useQuery({
    queryKey: queryKeys.agents.memoryFile(agent.id, selectedFile ?? ""),
    queryFn: () => agentsApi.memoryFile(agent.id, selectedFile!, companyId),
    enabled: Boolean(companyId && selectedFile),
  });

  const fileTree = useMemo(() => {
    if (!tree?.files.length) return [];
    return buildFileTree(
      Object.fromEntries(tree.files.map((f: AgentMemoryFileSummary) => [f.path, ""])),
    );
  }, [tree]);

  const isEmpty = !treeLoading && (!tree || tree.files.length === 0);

  // Mobile: show file panel or content, not both
  const [showFilePanel, setShowFilePanel] = useState(false);
  const mobileShowTree = isMobile && (!selectedFile || showFilePanel);
  const mobileShowContent = isMobile && selectedFile && !showFilePanel;

  // Resize handle for desktop
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = filePanelWidth;
    const onMouseMove = (ev: MouseEvent) => {
      const newWidth = Math.max(180, Math.min(400, startWidth + ev.clientX - startX));
      setFilePanelWidth(newWidth);
    };
    const onMouseUp = () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
  };

  if (treeLoading) {
    return (
      <div className="space-y-3 p-4">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-4 w-56" />
        <Skeleton className="h-4 w-40" />
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-muted-foreground gap-3">
        <Brain className="h-10 w-10 opacity-40" />
        <p className="text-sm">No memory files found for this agent.</p>
        <p className="text-xs opacity-70">
          Memory files appear in <code className="text-xs">MEMORY.md</code>,{" "}
          <code className="text-xs">memory/</code>, and{" "}
          <code className="text-xs">life/</code> within the agent home.
        </p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={cn("flex gap-0 min-h-[400px]", isMobile ? "flex-col" : "")}
    >
      {/* File tree sidebar */}
      {(!isMobile || mobileShowTree) && (
        <div
          className={cn(
            "shrink-0 border-r border-border overflow-y-auto",
            isMobile ? "border-r-0 border-b" : "",
          )}
          style={isMobile ? undefined : { width: filePanelWidth }}
        >
          <div className="px-3 py-2 border-b border-border">
            <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wide">
              <FolderOpen className="h-3.5 w-3.5" />
              Memory Files
            </div>
            {tree?.agentHome && (
              <p className="text-[10px] text-muted-foreground/60 mt-0.5 truncate" title={tree.agentHome}>
                {tree.agentHome}
              </p>
            )}
          </div>
          <PackageFileTree
            nodes={fileTree}
            selectedFile={selectedFile}
            expandedDirs={expandedDirs}
            onToggleDir={(dirPath) => {
              setExpandedDirs((prev) => {
                const next = new Set(prev);
                if (next.has(dirPath)) next.delete(dirPath);
                else next.add(dirPath);
                return next;
              });
            }}
            onSelectFile={(filePath) => {
              setSelectedFile(filePath);
              if (isMobile) setShowFilePanel(false);
            }}
            showCheckboxes={false}
          />
        </div>
      )}

      {/* Resize handle (desktop only) */}
      {!isMobile && (
        <div
          className="w-1 cursor-col-resize hover:bg-border/60 active:bg-border transition-colors shrink-0"
          onMouseDown={handleResizeStart}
        />
      )}

      {/* Content preview */}
      {(!isMobile || mobileShowContent) && (
        <div className="flex-1 min-w-0 overflow-y-auto">
          {isMobile && selectedFile && (
            <div className="px-3 py-2 border-b border-border">
              <Button
                variant="ghost"
                size="sm"
                className="gap-1 -ml-2 text-xs"
                onClick={() => setShowFilePanel(true)}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Back to files
              </Button>
            </div>
          )}

          {selectedFile ? (
            <div className="p-4">
              <div className="mb-3 flex items-center gap-2">
                <h3 className="text-sm font-medium truncate">{selectedFile}</h3>
                {fileDetail && (
                  <span className="text-[10px] text-muted-foreground">
                    {formatBytes(fileDetail.size)}
                  </span>
                )}
              </div>
              {fileLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-5/6" />
                </div>
              ) : fileDetail ? (
                fileDetail.language === "markdown" ? (
                  <div className="prose prose-sm dark:prose-invert max-w-none">
                    <MarkdownBody>{fileDetail.content}</MarkdownBody>
                  </div>
                ) : (
                  <pre className="text-xs bg-muted/50 rounded-md p-3 overflow-x-auto whitespace-pre-wrap break-words">
                    {fileDetail.content}
                  </pre>
                )
              ) : (
                <p className="text-sm text-muted-foreground">
                  Unable to load file content.
                </p>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-center h-full text-muted-foreground text-sm py-16">
              Select a file to preview its contents
            </div>
          )}
        </div>
      )}

      {/* Mobile: when nothing selected yet, show tree */}
      {isMobile && !selectedFile && !showFilePanel && (
        <div className="flex items-center justify-center py-8 text-muted-foreground text-sm">
          Select a file above to view its contents
        </div>
      )}
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
