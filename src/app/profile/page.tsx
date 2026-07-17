import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";

export default async function ProfilePage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/sign-in");

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  const { data: attributes } = await supabase
    .from("profile_attributes")
    .select("*")
    .eq("profile_id", user.id)
    .order("order_key", { nullsFirst: false });

  const { data: tags } = await supabase
    .from("identity_tags")
    .select("*")
    .eq("profile_id", user.id)
    .neq("display_position", "hidden")
    .order("order_key", { nullsFirst: false });

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="bg-white border-b px-6 py-4">
        <Link
          href="/dashboard"
          className="text-gray-400 hover:text-gray-600
                     text-sm transition-colors"
        >
          ← Dashboard
        </Link>
        <h1 className="text-xl font-bold text-gray-900">Profile</h1>
      </nav>

      <main className="max-w-2xl mx-auto p-6 space-y-6">
        {/* identity */}
        <div className="bg-white border rounded-lg p-6">
          <div className="flex items-center gap-4 mb-4">
            <div
              className="w-16 h-16 rounded-full bg-blue-100
                            flex items-center justify-center
                            text-2xl font-bold text-blue-600"
            >
              {profile?.username?.[0]?.toUpperCase()}
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900">
                {profile?.display_name || profile?.username}
              </h2>
              <p className="text-gray-500 text-sm">@{profile?.username}</p>
            </div>
          </div>

          {profile?.bio && (
            <p className="text-gray-600 text-sm mb-4">{profile.bio}</p>
          )}

          <div className="flex gap-2 flex-wrap">
            <span
              className="text-xs bg-gray-100 text-gray-600
                             px-2 py-1 rounded"
            >
              {profile?.trust_level}
            </span>
            <span
              className="text-xs bg-blue-50 text-blue-600
                             px-2 py-1 rounded"
            >
              {profile?.reputation_tier} reputation
            </span>
          </div>
        </div>

        {/* identity tags */}
        {tags && tags.length > 0 && (
          <div className="bg-white border rounded-lg p-6">
            <h3 className="font-semibold text-gray-900 mb-3">Recognition</h3>
            <div className="flex gap-2 flex-wrap">
              {tags.map((tag) => (
                <span
                  key={tag.id}
                  className="text-sm bg-purple-50 text-purple-700
                             border border-purple-200 px-3 py-1 rounded-full"
                >
                  {tag.label}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* attributes */}
        {attributes && attributes.length > 0 && (
          <div className="bg-white border rounded-lg p-6">
            <h3 className="font-semibold text-gray-900 mb-3">Details</h3>
            <dl className="space-y-2">
              {attributes.map((attr) => (
                <div key={attr.id} className="flex gap-3">
                  <dt className="text-sm text-gray-400 w-32 shrink-0">
                    {attr.key}
                  </dt>
                  <dd className="text-sm text-gray-900">{attr.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {/* empty state */}
        {(!tags || tags.length === 0) &&
          (!attributes || attributes.length === 0) && (
            <div className="bg-white border rounded-lg p-8 text-center">
              <p className="text-gray-400 text-sm">
                No tags or attributes yet.
              </p>
            </div>
          )}
      </main>
    </div>
  );
}
