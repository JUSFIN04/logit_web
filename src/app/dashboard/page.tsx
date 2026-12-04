import { createClient, createClientWithAccessToken } from "@/lib/supabase/server";
import { notFound, redirect } from "next/navigation";
import AppNavbar from "@/components/navigation/AppNavbar";
import DashboardTabs from "@/components/dashboard/DashboardTabs";
import TagsPanel from "@/components/dashboard/TagsPanel";
import SharedPanel from "@/components/dashboard/SharedPanel";
import NotificationsPanel from "@/components/dashboard/NotificationsPanel";
import FormsPanel from "@/components/dashboard/FormsPanel";
import DocumentPanel from "@/components/documents/DocumentPanel";
import { z } from "zod";

type Profile = {
  id: string;
  username: string | null;
  display_name: string | null;
  bio: string | null;
  trust_level: string | null;
  reputation_tier: string | null;
  avatar_url: string | null;
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ folder?: string; document?: string; tab?: string; filter?: string; page?: string; form?: string }>;
}) {
  const query = await searchParams;
  const { folder: selectedFolderId } = query;
  const parsedTab = z.enum(["calendar", "posts", "folders", "documents", "groups", "tags", "shared", "notifications", "forms"])
    .safeParse(query.tab ?? "posts");
  if (!parsedTab.success) notFound();
  if (parsedTab.data === "folders" || parsedTab.data === "documents") {
    const nextQuery = new URLSearchParams({ tab: "posts" });
    for (const key of ["folder", "document", "filter", "page", "form"] as const) {
      if (query[key]) nextQuery.set(key, query[key]);
    }
    redirect(`/dashboard?${nextQuery}`);
  }
  const activeTab = parsedTab.data;
  const returnQuery = new URLSearchParams({ tab: activeTab });
  for (const key of ["folder", "document", "filter", "page", "form"] as const) {
    if (query[key]) returnQuery.set(key, query[key]);
  }
  const signInHref = `/sign-in?next=${encodeURIComponent(`/dashboard?${returnQuery}`)}`;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(signInHref);

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) redirect(signInHref);

  const db = await createClientWithAccessToken(session.access_token);

  const { data: profile } = await db
    .from("profiles")
    .select("id, username, display_name, bio, trust_level, reputation_tier, avatar_url")
    .eq("id", user.id)
    .single();

  const { data: folders, error: foldersError } = await db
    .from("folders")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (foldersError) throw new Error(`Unable to load dashboard folders: ${foldersError.message}`);

  const { data: shareableFolderIds, error: shareableFoldersError } = await db.rpc("get_manageable_entity_ids", {
    p_table: "folders",
  });
  if (shareableFoldersError) console.error("Unable to load shareable folders:", shareableFoldersError);

  const { data: calendars } = await db
    .from("calendars")
    .select("id, name, color, visibility")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  let documentsQuery = db
    .from("documents")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (selectedFolderId) {
    documentsQuery = documentsQuery.eq("folder_id", selectedFolderId);
  }

  const { data: documents, error: documentsError } = await documentsQuery;

  if (documentsError) {
    console.error("Dashboard documents query failed:", documentsError);
  }

  const documentIds = (documents ?? []).map((document) => document.id);
  const { data: documentItems } = documentIds.length
    ? await db
        .from("document_items")
        .select("id, document_id, type, content, order_key, created_at")
        .in("document_id", documentIds)
        .is("deleted_at", null)
        .order("order_key", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
    : { data: [] };

  const { data: groups } = await db
    .from("groups")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  const groupIds = (groups ?? []).map((group) => group.id);
  const { data: groupEvents } = groupIds.length
    ? await db
        .from("observable_events")
        .select(`
          id, event_kind, entity_kind, entity_id,
          actor_id, created_at, payload,
          profiles:actor_id (
            id, username, display_name, avatar_url
          )
        `)
        .eq("entity_kind", "group")
        .in("entity_id", groupIds)
        .order("created_at", { ascending: false })
        .limit(120)
    : { data: [] };

  const calendarIds = (calendars ?? []).map((calendar) => calendar.id);
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString();

  const { data: calendarEvents } = calendarIds.length
    ? await db
        .from("calendar_events")
        .select("id, calendar_id, title, starts_at, ends_at, is_all_day, status, description, location")
        .in("calendar_id", calendarIds)
        .is("deleted_at", null)
        .gte("starts_at", from)
        .lte("starts_at", to)
        .order("starts_at", { ascending: true })
    : { data: [] };

  if (selectedFolderId && !(folders ?? []).some((folder) => folder.id === selectedFolderId)) notFound();

  return (
    <div className="min-h-screen bg-gray-50">
      <AppNavbar active="dashboard" />

      <main className="max-w-4xl mx-auto p-6 space-y-8">
        <DashboardTabs
          activeTab={activeTab}
          panel={
            activeTab === "tags" ? <TagsPanel /> :
            activeTab === "shared" ? <SharedPanel /> :
            activeTab === "notifications" ? <NotificationsPanel query={{ filter: query.filter, page: query.page }} /> :
            activeTab === "forms" ? <FormsPanel query={{ form: query.form, page: query.page }} /> :
            null
          }
          profile={profile as Profile | null}
          calendars={calendars ?? []}
          calendarEvents={calendarEvents ?? []}
          folders={folders ?? []}
          documents={documents ?? []}
          documentItems={(documentItems ?? []).map((item) => ({
            ...item,
            content: {
              ...((item.content as Record<string, unknown> | null) ?? {}),
              document_id: item.document_id,
            },
          }))}
          groups={groups ?? []}
          groupEvents={(groupEvents ?? []).map((event) => ({
            ...event,
            profiles: Array.isArray(event.profiles)
              ? event.profiles[0]
              : event.profiles,
          }))}
          selectedFolderId={selectedFolderId}
          documentPanel={activeTab === "posts" && query.document
            ? <DocumentPanel id={query.document} userId={user.id} dashboard />
            : null}
          shareableFolderIds={shareableFolderIds ?? []}
        />
      </main>
    </div>
  );
}
