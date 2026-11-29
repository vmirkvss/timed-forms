import { createClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../lib/config';
import { normalizeContent } from '../lib/defaults';
import type { AnswerKeys, FormContent, FormRow, ResponseRow } from '../lib/types';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export class ApiError extends Error {}

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new ApiError(translate(res.error.message));
  return res.data;
}

function translate(msg: string): string {
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'No connection to the server. Check your internet connection.';
  if (/JWT|token/i.test(msg)) return 'Your session has expired. Please sign in again.';
  if (/form_members|form_access|schema cache/i.test(msg))
    return 'Sharing tables are missing in the database. Run supabase/migrations/0003_sharing.sql in the Supabase SQL Editor.';
  if (/duplicate key|already exists/i.test(msg)) return 'This person already has access.';
  if (/forbidden|row-level security/i.test(msg)) return 'You do not have permission to do this.';
  if (/permission denied/i.test(msg))
    return 'No access to the database. Run the files from supabase/migrations in the Supabase SQL Editor (see README).';
  return msg;
}

export interface FormListItem {
  id: string;
  owner_id: string;
  title: string;
  published: boolean;
  created_at: string;
  updated_at: string;
  responses: number;
}

export async function listForms(): Promise<FormListItem[]> {
  const data = check(
    await supabase
      .from('forms')
      .select('id,owner_id,title,published,created_at,updated_at,responses(count)')
      .order('updated_at', { ascending: false }),
  ) as Array<Omit<FormListItem, 'responses'> & { responses: Array<{ count: number }> }>;
  return data.map((f) => ({ ...f, responses: f.responses?.[0]?.count ?? 0 }));
}

export async function createForm(title: string, content: FormContent, keys: AnswerKeys = {}): Promise<string> {
  const row = check(await supabase.from('forms').insert({ title, content }).select('id').single()) as { id: string };
  check(await supabase.from('form_keys').upsert({ form_id: row.id, keys }));
  return row.id;
}

export async function getForm(id: string): Promise<{ form: FormRow; keys: AnswerKeys }> {
  const form = check(await supabase.from('forms').select('*').eq('id', id).maybeSingle()) as FormRow | null;
  if (!form) throw new ApiError('Form not found, or you do not have access to it.');
  const k = check(await supabase.from('form_keys').select('keys').eq('form_id', id).maybeSingle()) as {
    keys: AnswerKeys;
  } | null;
  return { form: { ...form, content: normalizeContent(form.content) }, keys: k?.keys ?? {} };
}

export async function saveForm(id: string, title: string, content: FormContent, keys: AnswerKeys): Promise<void> {
  check(await supabase.from('forms').update({ title, content }).eq('id', id));
  check(await supabase.from('form_keys').upsert({ form_id: id, keys }));
}

export async function setPublished(id: string, published: boolean): Promise<void> {
  check(await supabase.from('forms').update({ published }).eq('id', id));
}

export async function deleteForm(id: string): Promise<void> {
  check(await supabase.from('forms').delete().eq('id', id));
}

export async function duplicateForm(id: string): Promise<string> {
  const { form, keys } = await getForm(id);
  return createForm(`${form.title} (copy)`, form.content, keys);
}

export async function listResponses(formId: string): Promise<ResponseRow[]> {
  const out: ResponseRow[] = [];
  const size = 1000;
  for (let from = 0; ; from += size) {
    const chunk = check(
      await supabase
        .from('responses')
        .select('*')
        .eq('form_id', formId)
        .order('created_at', { ascending: true })
        .range(from, from + size - 1),
    ) as ResponseRow[];
    out.push(...chunk);
    if (chunk.length < size) break;
  }
  return out;
}

export async function deleteResponse(id: string): Promise<void> {
  check(await supabase.from('responses').delete().eq('id', id));
}

export async function countResponses(formId: string): Promise<number> {
  const res = await supabase.from('responses').select('id', { count: 'exact', head: true }).eq('form_id', formId);
  if (res.error) throw new ApiError(translate(res.error.message));
  return res.count ?? 0;
}

export interface FormAccess {
  owner_email: string | null;
  members: Array<{ email: string; created_at: string; registered: boolean }>;
}

export async function getAccess(formId: string): Promise<FormAccess> {
  return check(await supabase.rpc('form_access', { p_form: formId })) as FormAccess;
}

export async function addMember(formId: string, email: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  check(
    await supabase
      .from('form_members')
      .insert({ form_id: formId, email: email.trim().toLowerCase(), added_by: data.session?.user.id }),
  );
}

export async function removeMember(formId: string, email: string): Promise<void> {
  check(await supabase.from('form_members').delete().eq('form_id', formId).eq('email', email));
}

export async function changePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new ApiError(/should be/i.test(error.message) ? 'Password is too short: at least 6 characters.' : /different/i.test(error.message) ? 'The new password must be different from the old one.' : translate(error.message));
}
