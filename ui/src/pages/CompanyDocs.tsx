import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CompanyDoc,
  CompanyDocFolder,
  CompanyDocRevision,
  CompanyDocWritePolicy,
} from "@paperclipai/shared";
import { ApiError } from "@/api/client";
import { companyDocsApi } from "@/api/companyDocs";
import { EmptyState } from "@/components/EmptyState";
import { MarkdownBody } from "@/components/MarkdownBody";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { PageSkeleton } from "@/components/PageSkeleton";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useCompany } from "@/context/CompanyContext";
import { Link, useNavigate, useParams } from "@/lib/router";
import { queryKeys } from "@/lib/queryKeys";
import { cn, formatDateTime, relativeTime } from "@/lib/utils";
import {
  BookOpen,
  Clock3,
  FileText,
  Folder,
  FolderOpen,
  History,
  Menu,
  Plus,
  Eye,
  Pencil,
  RotateCcw,
  Save,
} from "lucide-react";

type ParsedDocsRoute = {
  folderSlug: string | null;
  documentSlug: string | null;
};

type FolderFormState = {
  slug: string;
  name: string;
  description: string;
  ownerRole: string;
  writePolicy: CompanyDocWritePolicy;
};

type DocumentFormState = {
  slug: string;
  title: string;
  ownerRole: string;
  writePolicy: CompanyDocWritePolicy;
};

type DraftState = {
  title: string;
  body: string;
  ownerRole: string;
  writePolicy: CompanyDocWritePolicy;
  baseRevisionId: string | null;
};

const WRITE_POLICY_OPTIONS: { value: CompanyDocWritePolicy; label: string }[] = [
  { value: "owner_only", label: "Owner only" },
  { value: "leadership", label: "Leadership" },
  { value: "company", label: "Whole company" },
];

function parseDocsRoute(routePath: string | undefined): ParsedDocsRoute {
  const segments = (routePath ?? "").split("/").filter(Boolean);
  return {
    folderSlug: segments[0] ? decodeURIComponent(segments[0]) : null,
    documentSlug: segments[1] ? decodeURIComponent(segments[1]) : null,
  };
}

function docsRoute(folderSlug?: string | null, documentSlug?: string | null) {
  if (!folderSlug) return "/docs";
  if (!documentSlug) return `/docs/${encodeURIComponent(folderSlug)}`;
  return `/docs/${encodeURIComponent(folderSlug)}/${encodeURIComponent(documentSlug)}`;
}

function slugify(input: string) {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function actorLabel(document: Pick<CompanyDoc, "updatedByAgentId" | "updatedByUserId">) {
  if (document.updatedByUserId) return `board (${document.updatedByUserId})`;
  if (document.updatedByAgentId) return `agent (${document.updatedByAgentId})`;
  return "system";
}

function revisionActorLabel(revision: CompanyDocRevision) {
  if (revision.createdByUserId) return `board (${revision.createdByUserId})`;
  if (revision.createdByAgentId) return `agent (${revision.createdByAgentId})`;
  return "system";
}

export function CompanyDocs() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { selectedCompanyId } = useCompany();
  const { "*": routePath } = useParams<{ "*": string }>();
  const parsedRoute = useMemo(() => parseDocsRoute(routePath), [routePath]);

  const [folderDialogOpen, setFolderDialogOpen] = useState(false);
  const [documentDialogOpen, setDocumentDialogOpen] = useState(false);
  const [folderForm, setFolderForm] = useState<FolderFormState>({
    slug: "",
    name: "",
    description: "",
    ownerRole: "ceo",
    writePolicy: "leadership",
  });
  const [documentForm, setDocumentForm] = useState<DocumentFormState>({
    slug: "",
    title: "",
    ownerRole: "",
    writePolicy: "leadership",
  });
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [selectedRevisionId, setSelectedRevisionId] = useState<string | null>(null);
  const [documentMode, setDocumentMode] = useState<"view" | "edit">("view");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const indexQuery = useQuery({
    queryKey: selectedCompanyId ? queryKeys.companyDocs.index(selectedCompanyId) : ["company-docs", "index", "__idle__"],
    queryFn: () => companyDocsApi.getIndex(selectedCompanyId!),
    enabled: Boolean(selectedCompanyId),
  });

  const folders = indexQuery.data?.folders ?? [];
  const selectedFolder = useMemo(
    () => folders.find((folder) => folder.slug === parsedRoute.folderSlug) ?? folders[0] ?? null,
    [folders, parsedRoute.folderSlug],
  );

  const selectedDocumentSummary = useMemo(
    () => selectedFolder?.documents.find((doc) => doc.slug === parsedRoute.documentSlug) ?? null,
    [parsedRoute.documentSlug, selectedFolder],
  );

  const documentQuery = useQuery({
    queryKey:
      selectedCompanyId && selectedFolder && selectedDocumentSummary
        ? queryKeys.companyDocs.document(selectedCompanyId, selectedFolder.slug, selectedDocumentSummary.slug)
        : ["company-docs", "document", "__idle__"],
    queryFn: () => companyDocsApi.getDocument(selectedCompanyId!, selectedFolder!.slug, selectedDocumentSummary!.slug),
    enabled: Boolean(selectedCompanyId && selectedFolder && selectedDocumentSummary),
  });

  const revisionsQuery = useQuery({
    queryKey:
      selectedCompanyId && selectedFolder && selectedDocumentSummary
        ? queryKeys.companyDocs.revisions(selectedCompanyId, selectedFolder.slug, selectedDocumentSummary.slug)
        : ["company-docs", "revisions", "__idle__"],
    queryFn: () => companyDocsApi.listRevisions(selectedCompanyId!, selectedFolder!.slug, selectedDocumentSummary!.slug),
    enabled: Boolean(selectedCompanyId && selectedFolder && selectedDocumentSummary),
  });

  const selectedDocument = documentQuery.data ?? null;
  const selectedRevision = useMemo(
    () => revisionsQuery.data?.find((revision) => revision.id === selectedRevisionId) ?? null,
    [revisionsQuery.data, selectedRevisionId],
  );

  useEffect(() => {
    setBreadcrumbs([
      { label: "Docs", href: "/docs" },
      ...(selectedFolder ? [{ label: selectedFolder.name, href: docsRoute(selectedFolder.slug) }] : []),
      ...(selectedDocumentSummary ? [{ label: selectedDocumentSummary.title }] : []),
    ]);
  }, [selectedDocumentSummary, selectedFolder, setBreadcrumbs]);

  useEffect(() => {
    if (!selectedFolder) return;
    if (!parsedRoute.folderSlug) {
      navigate(docsRoute(selectedFolder.slug), { replace: true });
      return;
    }
    if (parsedRoute.folderSlug !== selectedFolder.slug) return;
    if (parsedRoute.documentSlug && !selectedDocumentSummary) {
      navigate(docsRoute(selectedFolder.slug), { replace: true });
    }
  }, [navigate, parsedRoute.documentSlug, parsedRoute.folderSlug, selectedDocumentSummary, selectedFolder]);

  useEffect(() => {
    if (!selectedDocument) {
      setDraft(null);
      setSelectedRevisionId(null);
      setDocumentMode("view");
      return;
    }
    setDraft({
      title: selectedDocument.title,
      body: selectedDocument.body,
      ownerRole: selectedDocument.ownerRole,
      writePolicy: selectedDocument.writePolicy,
      baseRevisionId: selectedDocument.latestRevisionId,
    });
    setSelectedRevisionId(null);
    setDocumentMode("view");
  }, [selectedDocument?.id, selectedDocument?.latestRevisionId]);

  const invalidateDocs = async () => {
    if (!selectedCompanyId) return;
    await queryClient.invalidateQueries({ queryKey: queryKeys.companyDocs.index(selectedCompanyId) });
    if (selectedFolder && selectedDocumentSummary) {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.companyDocs.document(selectedCompanyId, selectedFolder.slug, selectedDocumentSummary.slug),
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.companyDocs.revisions(selectedCompanyId, selectedFolder.slug, selectedDocumentSummary.slug),
      });
    }
  };

  const createFolder = useMutation({
    mutationFn: () =>
      companyDocsApi.createFolder(selectedCompanyId!, {
        slug: folderForm.slug,
        name: folderForm.name,
        description: folderForm.description || null,
        ownerRole: folderForm.ownerRole,
        writePolicy: folderForm.writePolicy,
      }),
    onSuccess: async (folder) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.companyDocs.index(selectedCompanyId!) });
      setFolderDialogOpen(false);
      setFolderForm({
        slug: "",
        name: "",
        description: "",
        ownerRole: "ceo",
        writePolicy: "leadership",
      });
      navigate(docsRoute(folder.slug));
    },
    onError: (error) => {
      setSaveError(error instanceof Error ? error.message : "Failed to create folder");
    },
  });

  const createDocument = useMutation({
    mutationFn: () =>
      companyDocsApi.createDocument(selectedCompanyId!, selectedFolder!.slug, {
        slug: documentForm.slug,
        title: documentForm.title,
        body: "",
        ownerRole: documentForm.ownerRole || undefined,
        writePolicy: documentForm.writePolicy,
      }),
    onSuccess: async (document) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.companyDocs.index(selectedCompanyId!) });
      setDocumentDialogOpen(false);
      setDocumentForm({
        slug: "",
        title: "",
        ownerRole: "",
        writePolicy: selectedFolder?.writePolicy ?? "leadership",
      });
      navigate(docsRoute(selectedFolder?.slug, document.slug));
    },
    onError: (error) => {
      setSaveError(error instanceof Error ? error.message : "Failed to create document");
    },
  });

  const updateDocument = useMutation({
    mutationFn: async (input: DraftState) =>
      companyDocsApi.updateDocument(selectedCompanyId!, selectedFolder!.slug, selectedDocumentSummary!.slug, {
        title: input.title,
        body: input.body,
        ownerRole: input.ownerRole,
        writePolicy: input.writePolicy,
        baseRevisionId: input.baseRevisionId,
      }),
    onSuccess: async (document) => {
      setDraft({
        title: document.title,
        body: document.body,
        ownerRole: document.ownerRole,
        writePolicy: document.writePolicy,
        baseRevisionId: document.latestRevisionId,
      });
      setSaveError(null);
      await invalidateDocs();
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) {
        await invalidateDocs();
        setSaveError("This document changed remotely. The latest version was reloaded.");
        return;
      }
      setSaveError(error instanceof Error ? error.message : "Failed to save document");
    },
  });

  const restoreRevision = useMutation({
    mutationFn: (revisionId: string) =>
      companyDocsApi.restoreRevision(selectedCompanyId!, selectedFolder!.slug, selectedDocumentSummary!.slug, revisionId),
    onSuccess: async () => {
      setSelectedRevisionId(null);
      setSaveError(null);
      await invalidateDocs();
    },
    onError: (error) => {
      setSaveError(error instanceof Error ? error.message : "Failed to restore revision");
    },
  });

  const hasUnsavedChanges = Boolean(
    selectedDocument
    && draft
    && (
      draft.title !== selectedDocument.title
      || draft.body !== selectedDocument.body
      || draft.ownerRole !== selectedDocument.ownerRole
      || draft.writePolicy !== selectedDocument.writePolicy
    ),
  );

  if (!selectedCompanyId) {
    return <div className="text-sm text-muted-foreground">Select a company.</div>;
  }

  if (indexQuery.isLoading) {
    return <PageSkeleton variant="detail" />;
  }

  if (indexQuery.error) {
    return <div className="text-sm text-destructive">{indexQuery.error instanceof Error ? indexQuery.error.message : "Failed to load docs"}</div>;
  }

  const activeDocument = selectedRevision
    ? {
        title: selectedRevision.title,
        body: selectedRevision.body,
        ownerRole: selectedRevision.ownerRole,
        writePolicy: selectedRevision.writePolicy,
      }
    : draft;
  const effectiveDocumentMode = selectedRevision ? "view" : documentMode;

  const sidebarContent = (
    <>
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <h1 className="text-sm font-semibold">Docs</h1>
          <p className="text-xs text-muted-foreground">Company-readable knowledge</p>
        </div>
        <Button size="sm" variant="outline" onClick={() => {
          setSaveError(null);
          setFolderDialogOpen(true);
        }}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          Folder
        </Button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {folders.length === 0 ? (
          <EmptyState icon={BookOpen} message="No folders yet." />
        ) : (
          <div className="space-y-3">
            {folders.map((folder) => {
              const folderActive = folder.slug === selectedFolder?.slug;
              return (
                <div key={folder.id} className="space-y-1">
                  <Link
                    to={docsRoute(folder.slug)}
                    onClick={() => setMobileSidebarOpen(false)}
                    className={cn(
                      "flex items-center justify-between rounded-md border px-3 py-2 transition-colors",
                      folderActive ? "border-primary/40 bg-primary/5" : "border-transparent hover:border-border hover:bg-accent/40",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {folderActive ? <FolderOpen className="h-4 w-4 shrink-0" /> : <Folder className="h-4 w-4 shrink-0" />}
                        <span className="truncate text-sm font-medium">{folder.name}</span>
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        {folder.documentCount} document{folder.documentCount === 1 ? "" : "s"} • {folder.writePolicy}
                      </p>
                    </div>
                  </Link>

                  <div className="ml-4 space-y-1">
                    {folder.documents.map((document) => (
                      <Link
                        key={document.id}
                        to={docsRoute(folder.slug, document.slug)}
                        onClick={() => setMobileSidebarOpen(false)}
                        className={cn(
                          "flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors",
                          selectedDocumentSummary?.id === document.id
                            ? "bg-accent text-foreground"
                            : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                        )}
                      >
                        <FileText className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{document.title}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );

  return (
    <div className="flex h-[calc(100vh-8rem)] min-h-[38rem] overflow-hidden rounded-lg border border-border bg-card">
      <aside className="hidden w-80 shrink-0 border-r border-border bg-muted/15 md:flex md:flex-col">
        {sidebarContent}
      </aside>

      <section className="min-w-0 flex-1 overflow-y-auto">
        {saveError && (
          <div className="border-b border-destructive/30 bg-destructive/5 px-5 py-3 text-sm text-destructive">
            {saveError}
          </div>
        )}

        {!selectedFolder ? (
          <EmptyState icon={BookOpen} message="No docs folders available." action="Create folder" onAction={() => setFolderDialogOpen(true)} />
        ) : !selectedDocumentSummary ? (
          <div className="mx-auto flex h-full max-w-3xl flex-col justify-center px-6 py-10">
            <div className="rounded-xl border border-border bg-background p-6">
              <div className="flex items-center gap-2 text-muted-foreground">
                <FolderOpen className="h-5 w-5" />
                <span className="text-sm uppercase tracking-[0.14em]">{selectedFolder.slug}</span>
              </div>
              <h2 className="mt-3 text-2xl font-semibold">{selectedFolder.name}</h2>
              {selectedFolder.description ? (
                <p className="mt-2 text-sm text-muted-foreground">{selectedFolder.description}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
                <span className="rounded-full border border-border px-2 py-1">owner {selectedFolder.ownerRole}</span>
                <span className="rounded-full border border-border px-2 py-1">write {selectedFolder.writePolicy}</span>
                <span className="rounded-full border border-border px-2 py-1">updated {relativeTime(selectedFolder.updatedAt)}</span>
              </div>
              <div className="mt-6">
                <Button onClick={() => {
                  setSaveError(null);
                  setDocumentDialogOpen(true);
                  setDocumentForm({
                    slug: "",
                    title: "",
                    ownerRole: selectedFolder.ownerRole,
                    writePolicy: selectedFolder.writePolicy,
                  });
                }}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New document
                </Button>
              </div>
            </div>
          </div>
        ) : documentQuery.isLoading || !selectedDocument || !draft ? (
          <div className="p-6">
            <PageSkeleton variant="detail" />
          </div>
        ) : (
          <div className="mx-auto max-w-5xl px-4 py-4 md:px-6 md:py-6">
            <div className="mb-4 flex items-center justify-between gap-2 md:hidden">
              <Sheet open={mobileSidebarOpen} onOpenChange={setMobileSidebarOpen}>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm">
                    <Menu className="mr-1.5 h-4 w-4" />
                    Docs
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[85vw] max-w-sm p-0">
                  <SheetHeader className="border-b border-border px-4 py-3">
                    <SheetTitle className="text-sm">Docs</SheetTitle>
                  </SheetHeader>
                  <div className="flex h-full min-h-0 flex-col bg-muted/15">
                    {sidebarContent}
                  </div>
                </SheetContent>
              </Sheet>
            </div>

            <div className="flex flex-wrap items-start justify-between gap-3">
              {effectiveDocumentMode === "edit" ? (
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-[0.16em] text-muted-foreground">{selectedFolder.name}</p>
                  <h2 className="mt-1 text-2xl font-semibold">{selectedDocument.title}</h2>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                    <span className="rounded-full border border-border px-2 py-1">owner {selectedDocument.ownerRole}</span>
                    <span className="rounded-full border border-border px-2 py-1">write {selectedDocument.writePolicy}</span>
                    <span className="rounded-full border border-border px-2 py-1">last edited {relativeTime(selectedDocument.updatedAt)}</span>
                    <span className="rounded-full border border-border px-2 py-1">{actorLabel(selectedDocument)}</span>
                  </div>
                </div>
              ) : <div />}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Tabs value={effectiveDocumentMode} onValueChange={(value) => setDocumentMode(value as "view" | "edit") }>
                  <TabsList>
                    <TabsTrigger value="view" className="gap-1.5">
                      <Eye className="h-4 w-4" />
                      View
                    </TabsTrigger>
                    <TabsTrigger value="edit" className="gap-1.5" disabled={Boolean(selectedRevision)}>
                      <Pencil className="h-4 w-4" />
                      Edit
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <Button
                  variant="outline"
                  onClick={() => {
                    setSaveError(null);
                    setDocumentDialogOpen(true);
                    setDocumentForm({
                      slug: "",
                      title: "",
                      ownerRole: selectedFolder.ownerRole,
                      writePolicy: selectedFolder.writePolicy,
                    });
                  }}
                >
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New doc
                </Button>
                {effectiveDocumentMode === "edit" ? (
                  <Button
                    onClick={() => draft && updateDocument.mutate(draft)}
                    disabled={!hasUnsavedChanges || updateDocument.isPending || Boolean(selectedRevision)}
                  >
                    <Save className="mr-1.5 h-3.5 w-3.5" />
                    {updateDocument.isPending ? "Saving..." : "Save"}
                  </Button>
                ) : null}
              </div>
            </div>

            <div className={cn("mt-6 grid gap-6", effectiveDocumentMode === "edit" ? "xl:grid-cols-[minmax(0,1fr)_18rem]" : "grid-cols-1")}>
              <div className="space-y-4">
                {selectedRevision && effectiveDocumentMode === "edit" ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium">Viewing revision {selectedRevision.revisionNumber}</p>
                        <p className="text-xs text-muted-foreground">
                          {revisionActorLabel(selectedRevision)} • {formatDateTime(selectedRevision.createdAt)}
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <Button variant="outline" size="sm" onClick={() => setSelectedRevisionId(null)}>
                          Back to latest
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => restoreRevision.mutate(selectedRevision.id)}
                          disabled={restoreRevision.isPending}
                        >
                          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                          Restore
                        </Button>
                      </div>
                    </div>
                    <div className="mt-4 rounded-md border border-border bg-background p-4">
                      <MarkdownBody className="prose prose-sm max-w-none dark:prose-invert">
                        {selectedRevision.body}
                      </MarkdownBody>
                    </div>
                  </div>
                ) : null}

                {effectiveDocumentMode === "edit" ? (
                  <>
                    <div className="grid gap-4 md:grid-cols-3">
                      <div className="space-y-2">
                        <Label htmlFor="doc-title">Title</Label>
                        <Input
                          id="doc-title"
                          value={activeDocument?.title ?? ""}
                          disabled={Boolean(selectedRevision)}
                          onChange={(event) =>
                            setDraft((current) => current ? { ...current, title: event.target.value } : current)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="doc-owner">Owner role</Label>
                        <Input
                          id="doc-owner"
                          value={activeDocument?.ownerRole ?? ""}
                          disabled={Boolean(selectedRevision)}
                          onChange={(event) =>
                            setDraft((current) => current ? { ...current, ownerRole: event.target.value.toLowerCase() } : current)
                          }
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Write policy</Label>
                        <Select
                          value={activeDocument?.writePolicy ?? "leadership"}
                          disabled={Boolean(selectedRevision)}
                          onValueChange={(value) =>
                            setDraft((current) => current ? { ...current, writePolicy: value as CompanyDocWritePolicy } : current)
                          }
                        >
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {WRITE_POLICY_OPTIONS.map((option) => (
                              <SelectItem key={option.value} value={option.value}>
                                {option.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="rounded-lg border border-border bg-background p-3">
                      <MarkdownEditor
                        value={activeDocument?.body ?? ""}
                        onChange={(body) =>
                          setDraft((current) => current ? { ...current, body } : current)
                        }
                        placeholder="Write markdown"
                        bordered={false}
                        className="bg-transparent"
                        contentClassName="min-h-[28rem] text-[15px] leading-7"
                        onSubmit={() => draft && updateDocument.mutate(draft)}
                      />
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg border border-border bg-background px-6 py-5">
                    <MarkdownBody className="prose prose-sm min-h-[28rem] max-w-none dark:prose-invert">
                      {activeDocument?.body ?? ""}
                    </MarkdownBody>
                  </div>
                )}
              </div>

              {effectiveDocumentMode === "edit" ? (
                <aside className="space-y-3">
                  <div className="rounded-lg border border-border bg-background p-4">
                    <div className="flex items-center gap-2">
                      <History className="h-4 w-4" />
                      <h3 className="text-sm font-semibold">Revision history</h3>
                    </div>
                    <div className="mt-3 space-y-2">
                      {(revisionsQuery.data ?? []).map((revision) => {
                        const active = revision.id === selectedRevisionId || (!selectedRevisionId && revision.id === selectedDocument.latestRevisionId);
                        return (
                          <button
                            key={revision.id}
                            type="button"
                            className={cn(
                              "w-full rounded-md border px-3 py-2 text-left transition-colors",
                              active ? "border-primary/40 bg-primary/5" : "border-border hover:bg-accent/40",
                            )}
                            onClick={() => setSelectedRevisionId(revision.id === selectedDocument.latestRevisionId ? null : revision.id)}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-medium">rev {revision.revisionNumber}</span>
                              <span className="text-xs text-muted-foreground">{relativeTime(revision.createdAt)}</span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                              {revisionActorLabel(revision)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="rounded-lg border border-border bg-background p-4 text-sm">
                    <div className="flex items-center gap-2">
                      <Clock3 className="h-4 w-4" />
                      <span className="font-medium">Last saved</span>
                    </div>
                    <p className="mt-2 text-muted-foreground">{formatDateTime(selectedDocument.updatedAt)}</p>
                  </div>
                </aside>
              ) : null}
            </div>
          </div>
        )}
      </section>

      <Dialog open={folderDialogOpen} onOpenChange={setFolderDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create folder</DialogTitle>
            <DialogDescription>Add a top-level company docs folder.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="folder-name">Name</Label>
              <Input
                id="folder-name"
                value={folderForm.name}
                onChange={(event) => {
                  const name = event.target.value;
                  setFolderForm((current) => ({
                    ...current,
                    name,
                    slug: current.slug === "" || current.slug === slugify(current.name) ? slugify(name) : current.slug,
                  }));
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="folder-slug">Slug</Label>
              <Input
                id="folder-slug"
                value={folderForm.slug}
                onChange={(event) => setFolderForm((current) => ({ ...current, slug: slugify(event.target.value) }))}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="folder-description">Description</Label>
              <Input
                id="folder-description"
                value={folderForm.description}
                onChange={(event) => setFolderForm((current) => ({ ...current, description: event.target.value }))}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="folder-owner">Owner role</Label>
                <Input
                  id="folder-owner"
                  value={folderForm.ownerRole}
                  onChange={(event) => setFolderForm((current) => ({ ...current, ownerRole: event.target.value.toLowerCase() }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Write policy</Label>
                <Select
                  value={folderForm.writePolicy}
                  onValueChange={(value) => setFolderForm((current) => ({ ...current, writePolicy: value as CompanyDocWritePolicy }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WRITE_POLICY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => createFolder.mutate()} disabled={createFolder.isPending}>
              {createFolder.isPending ? "Creating..." : "Create folder"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={documentDialogOpen} onOpenChange={setDocumentDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create document</DialogTitle>
            <DialogDescription>Add a markdown document to {selectedFolder?.name ?? "this folder"}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="doc-create-title">Title</Label>
              <Input
                id="doc-create-title"
                value={documentForm.title}
                onChange={(event) => {
                  const title = event.target.value;
                  setDocumentForm((current) => ({
                    ...current,
                    title,
                    slug: current.slug === "" || current.slug === slugify(current.title) ? slugify(title) : current.slug,
                  }));
                }}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="doc-create-slug">Slug</Label>
              <Input
                id="doc-create-slug"
                value={documentForm.slug}
                onChange={(event) => setDocumentForm((current) => ({ ...current, slug: slugify(event.target.value) }))}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="doc-create-owner">Owner role</Label>
                <Input
                  id="doc-create-owner"
                  value={documentForm.ownerRole}
                  onChange={(event) => setDocumentForm((current) => ({ ...current, ownerRole: event.target.value.toLowerCase() }))}
                />
              </div>
              <div className="space-y-2">
                <Label>Write policy</Label>
                <Select
                  value={documentForm.writePolicy}
                  onValueChange={(value) => setDocumentForm((current) => ({ ...current, writePolicy: value as CompanyDocWritePolicy }))}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WRITE_POLICY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDocumentDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => createDocument.mutate()} disabled={createDocument.isPending || !selectedFolder}>
              {createDocument.isPending ? "Creating..." : "Create document"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
