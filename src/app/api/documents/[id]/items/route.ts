import { createClient, createClientWithAccessToken } from "@/lib/supabase/server";
import { NextResponse } from "next/server";
import { z } from "zod";

const CreateItemSchema = z.object({
  type: z.enum([
    "heading",
    "text",
    "callout",
    "quote",
    "divider",
    "image",
    "video",
    "audio",
    "file",
    "link",
    "code",
    "table",
    "checklist",
    "poll",
    "rating",
    "vote",
    "citation",
    "glossary_term",
    "countdown",
    "recurring_marker",
    "calendar_item",
    "invoice",
    "timeline",
    "contract",
  ]),
  content: z.record(z.string(), z.unknown()).optional(),
  section_id: z.string().uuid().optional(),
  order_key: z.string().optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = await createClientWithAccessToken(session.access_token);

  // verify user can access this document
  const { data: doc } = await supabase
    .from("documents")
    .select("id, owner_id")
    .eq("id", id)
    .is("deleted_at", null)
    .single();

  if (!doc) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  if (doc.owner_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json();
  const parsed = CreateItemSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const itemId = crypto.randomUUID()

  const { error } = await db
    .from("document_items")
    .insert({
      id: itemId,
      document_id: id,
      type: parsed.data.type,
      content: parsed.data.content ?? null,
      section_id: parsed.data.section_id ?? null,
      order_key: parsed.data.order_key ?? null,
      owner_id: user.id,
    })

  if (error) {
    if (error.code === "42501") {
      return NextResponse.json(
        { error: "Forbidden by RLS policy", detail: error.message },
        { status: 403 },
      );
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json(
    {
      id: itemId,
      type: parsed.data.type,
      content: parsed.data.content ?? null,
      order_key: parsed.data.order_key ?? null,
      created_at: new Date().toISOString(),
    },
    { status: 201 },
  );
}
