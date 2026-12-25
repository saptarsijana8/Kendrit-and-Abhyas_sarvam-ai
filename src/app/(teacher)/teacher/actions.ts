"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireTeacher } from "@/lib/auth/session";
import { logEvent } from "@/lib/log";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateJoinCode } from "@/lib/utils/join-code";
import {
  createAssignmentSchema,
  createClassSchema,
  createMaterialSchema,
  createQuestionSchema,
  firstIssue,
  idSchema,
  parseDueAt,
  updateReportSchema,
} from "@/lib/validation/schemas";

/**
 * CLASS — teacher workspace.
 *
 * Every write here runs through the teacher's own RLS-scoped client, so the
 * database policies in migration 0002 are the boundary: a teacher can only
 * create, read or change rows that belong to their own classes.
 */

export interface TeacherState {
  error?: string;
  saved?: boolean;
  message?: string;
}

/* -------------------------------------------------------------------------- */
/* Classes                                                                     */
/* -------------------------------------------------------------------------- */

export async function createClassAction(_prev: TeacherState, formData: FormData): Promise<TeacherState> {
  const parsed = createClassSchema.safeParse({ name: formData.get("name") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  // 8 characters from 32 symbols = 40 bits. Retry on the (very unlikely)
  // unique-code collision.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const joinCode = generateJoinCode();
    const { data, error } = await supabase
      .from("classes")
      .insert({ name: parsed.data.name, teacher_id: session.userId, join_code: joinCode })
      .select("id")
      .single();

    if (!error && data) {
      revalidatePath("/teacher");
      redirect(`/teacher/classes/${data.id}`);
    }
    if (error && error.code !== "23505") break;
  }

  return { error: "Could not create the class. Please try again." };
}

export async function rotateJoinCodeAction(formData: FormData): Promise<void> {
  const classId = idSchema.safeParse(formData.get("classId"));
  if (!classId.success) return;

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const joinCode = generateJoinCode();
    const { error } = await supabase
      .from("classes")
      .update({ join_code: joinCode, join_code_expires_at: null })
      .eq("id", classId.data)
      .eq("teacher_id", session.userId);
    if (!error) break;
    if (attempt === 4) logEvent("teacher.rotate_code_failed", { reason: error.code ?? "unknown" });
  }

  revalidatePath(`/teacher/classes/${classId.data}`);
}

export async function deleteClassAction(formData: FormData): Promise<void> {
  const classId = idSchema.safeParse(formData.get("classId"));
  if (!classId.success) return;

  await requireTeacher();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("classes").delete().eq("id", classId.data);
  if (error) logEvent("teacher.delete_class_failed", { reason: error.code ?? "unknown" });
  revalidatePath("/teacher");
  redirect("/teacher");
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const classId = idSchema.safeParse(formData.get("classId"));
  const studentId = idSchema.safeParse(formData.get("studentId"));
  if (!classId.success || !studentId.success) return;

  await requireTeacher();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("class_members")
    .delete()
    .eq("class_id", classId.data)
    .eq("student_id", studentId.data);
  if (error) logEvent("teacher.remove_member_failed", { reason: error.code ?? "unknown" });
  revalidatePath(`/teacher/classes/${classId.data}`);
}

/* -------------------------------------------------------------------------- */
/* Assignments                                                                 */
/* -------------------------------------------------------------------------- */

export async function createAssignmentAction(_prev: TeacherState, formData: FormData): Promise<TeacherState> {
  const questionIds = String(formData.get("questionIds") ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  const parsed = createAssignmentSchema.safeParse({
    classId: formData.get("classId"),
    title: formData.get("title"),
    instructions: formData.get("instructions") || undefined,
    topicId: formData.get("topicId") || null,
    questionIds,
    dueAt: formData.get("dueAt") || null,
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  // The form sends a local datetime ("2026-12-31T10:00"); normalise it here.
  const dueAt = parseDueAt(parsed.data.dueAt);
  if (dueAt === undefined) return { error: "That due date could not be read. Please pick it again." };

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase.from("assignments").insert({
    class_id: parsed.data.classId,
    title: parsed.data.title,
    instructions: parsed.data.instructions ?? null,
    topic_id: parsed.data.topicId ?? null,
    question_ids: parsed.data.questionIds,
    due_at: dueAt,
    created_by: session.userId,
  });

  if (error) {
    if (error.code === "23514") return { error: "One of the selected questions is not available to you." };
    return { error: "Could not create the assignment. Please check that the class is yours." };
  }

  revalidatePath(`/teacher/classes/${parsed.data.classId}`);
  return { saved: true };
}

export async function deleteAssignmentAction(formData: FormData): Promise<void> {
  const assignmentId = idSchema.safeParse(formData.get("assignmentId"));
  const classId = idSchema.safeParse(formData.get("classId"));
  if (!assignmentId.success || !classId.success) return;

  await requireTeacher();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("assignments").delete().eq("id", assignmentId.data);
  if (error) logEvent("teacher.delete_assignment_failed", { reason: error.code ?? "unknown" });
  revalidatePath(`/teacher/classes/${classId.data}`);
}

/* -------------------------------------------------------------------------- */
/* Content (learning materials and questions)                                  */
/* -------------------------------------------------------------------------- */

export async function createMaterialAction(_prev: TeacherState, formData: FormData): Promise<TeacherState> {
  const parsed = createMaterialSchema.safeParse({
    topicId: formData.get("topicId"),
    title: formData.get("title"),
    body: formData.get("body"),
    language: formData.get("language") || "en",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  // A new material is a draft until a teacher marks it reviewed/published.
  const { error } = await supabase.from("learning_materials").insert({
    topic_id: parsed.data.topicId,
    title: parsed.data.title,
    body: parsed.data.body,
    language: parsed.data.language,
    status: "draft",
    created_by: session.userId,
  });

  if (error) return { error: "Could not save the material." };

  revalidatePath("/teacher/content");
  return { saved: true };
}

export async function publishMaterialAction(formData: FormData): Promise<void> {
  const materialId = idSchema.safeParse(formData.get("materialId"));
  if (!materialId.success) return;

  await requireTeacher();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase
    .from("learning_materials")
    .update({ status: "published", published_at: new Date().toISOString(), reviewed_by: null })
    .eq("id", materialId.data);
  if (error) logEvent("teacher.publish_material_failed", { reason: error.code ?? "unknown" });
  revalidatePath("/teacher/content");
}

export async function createQuestionAction(_prev: TeacherState, formData: FormData): Promise<TeacherState> {
  const options = [formData.get("optionA"), formData.get("optionB"), formData.get("optionC"), formData.get("optionD")]
    .map((value) => String(value ?? "").trim())
    .filter((value) => value.length > 0);

  const parsed = createQuestionSchema.safeParse({
    topicId: formData.get("topicId"),
    prompt: formData.get("prompt"),
    options,
    correctIndex: Number(formData.get("correctIndex") ?? 0),
    explanation: formData.get("explanation"),
    difficulty: Number(formData.get("difficulty") ?? 1),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  if (parsed.data.correctIndex >= parsed.data.options.length) {
    return { error: "The correct answer must be one of the options you filled in." };
  }

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const { data: question, error } = await supabase
    .from("questions")
    .insert({
      topic_id: parsed.data.topicId,
      prompt: parsed.data.prompt,
      options: parsed.data.options,
      language: "en",
      difficulty: parsed.data.difficulty,
      status: "draft",
      created_by: session.userId,
    })
    .select("id")
    .single();

  if (error || !question) return { error: "Could not save the question." };

  // The answer key and the explanation live in the protected table.
  const { error: keyError } = await supabase.from("question_answer_keys").insert({
    question_id: question.id,
    answer_key: { correct_index: parsed.data.correctIndex },
    explanation: parsed.data.explanation,
  });

  if (keyError) return { error: "The question was saved but its answer key was not. Please delete it and try again." };

  revalidatePath("/teacher/content");
  return { saved: true };
}

export async function setQuestionStatusAction(formData: FormData): Promise<void> {
  const questionId = idSchema.safeParse(formData.get("questionId"));
  const status = String(formData.get("status") ?? "");
  if (!questionId.success || !["draft", "reviewed", "published", "archived"].includes(status)) return;

  await requireTeacher();
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.from("questions").update({ status }).eq("id", questionId.data);
  if (error) logEvent("teacher.question_status_failed", { reason: error.code ?? "unknown" });
  revalidatePath("/teacher/content");
}

/* -------------------------------------------------------------------------- */
/* Review queue                                                                */
/* -------------------------------------------------------------------------- */

export async function updateReportStatusAction(_prev: TeacherState, formData: FormData): Promise<TeacherState> {
  const parsed = updateReportSchema.safeParse({
    reportId: formData.get("reportId"),
    status: formData.get("status"),
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const session = await requireTeacher();
  const supabase = await createSupabaseServerClient();

  const { error } = await supabase
    .from("ai_reports")
    .update({
      status: parsed.data.status,
      reviewed_by: session.userId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", parsed.data.reportId);

  if (error) return { error: "Could not update the report." };

  revalidatePath("/teacher/review");
  return { saved: true };
}
