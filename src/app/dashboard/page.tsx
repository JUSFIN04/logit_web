import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import FolderList from "@/components/folders/FolderList";
import DocumentList from "@/components/documents/DocumentList";
import SearchBar from "@/components/search/SearchBar";
import GroupList from "@/components/groups/GroupList";
import NotificationBell from "@/components/notifications/NotificationBell";

export default async function DashboardPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: profile } = await supabase
    .from("profiles")
    .select("username, display_name, reputation_tier")
    .eq("id", user.id)
    .single();

  const { data: folders } = await supabase
    .from("folders")
    .select("*")
    .is("deleted_at", null)
    .is("parent_id", null)
    .order("created_at", { ascending: false });

  const { data: documents } = await supabase
    .from("documents")
    .select("*")
    .is("deleted_at", null)
    .is("folder_id", null)
    .order("created_at", { ascending: false });

  const { data: groups } = await supabase
    .from("groups")
    .select("*")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  return (
    <div className="min-h-screen bg-gray-50">
      <nav
        className="bg-white border-b px-6 py-4
                flex items-center justify-between gap-4"
      >
        <h1 className="text-xl font-bold text-gray-900">Logit</h1>
        <SearchBar />
        <Link
          href="/messages"
          className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
        >
          Messages
        </Link>
        <Link
          href="/calendar"
          className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
        >
          Calendar
        </Link>
        <NotificationBell />
        <Link
          href="/profile"
          className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
        >
          @{profile?.username ?? "profile"}
        </Link>
      </nav>

      <main className="max-w-4xl mx-auto p-6 space-y-8">
        <FolderList initialFolders={folders ?? []} />
        <DocumentList initialDocuments={documents ?? []} />
        <GroupList initialGroups={groups ?? []} />
      </main>
    </div>
  );
}
