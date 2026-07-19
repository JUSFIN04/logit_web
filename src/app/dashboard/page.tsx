import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import FolderList from "@/components/folders/FolderList";
import DocumentList from "@/components/documents/DocumentList";
import GroupList from "@/components/groups/GroupList";
import AppNavbar from "@/components/navigation/AppNavbar";

export default async function DashboardPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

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
      <AppNavbar active="dashboard" />

      <main className="max-w-4xl mx-auto p-6 space-y-8">
        <div className="bg-white border rounded-lg p-4 flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-900">Calendar</p>
            <p className="text-xs text-gray-500">
              Manage events and reminders.
            </p>
          </div>
          <Link
            href="/calendar"
            className="text-sm text-blue-600 hover:text-blue-700 font-medium transition-colors"
          >
            Open calendar
          </Link>
        </div>
        <FolderList initialFolders={folders ?? []} />
        <DocumentList initialDocuments={documents ?? []} />
        <GroupList initialGroups={groups ?? []} />
      </main>
    </div>
  );
}
