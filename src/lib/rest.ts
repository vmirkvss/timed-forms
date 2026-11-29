import { SUPABASE_ANON_KEY, SUPABASE_URL } from './config';
import { normalizeContent } from './defaults';
import type { Answers, FormContent, ResponseStatus, Timings } from './types';

/**
 * Minimal client for the two public RPCs participants need. Plain fetch keeps
 * the participant page small: supabase-js is only loaded for owners.
 */

export class RpcError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
  }
}

async function rpc<T>(name: string, body: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new RpcError('network', 0, true);
  }
  if (!res.ok) {
    let msg = `http_${res.status}`;
    try {
      const j = (await res.json()) as { message?: string };
      if (j.message) msg = j.message;
    } catch {
      /* ignore */
    }
    throw new RpcError(msg, res.status, res.status >= 500 || res.status === 429 || res.status === 408);
  }
  const text = await res.text();
  return (text ? JSON.parse(text) : null) as T;
}

export interface PublicForm {
  id: string;
  title: string;
  content: FormContent;
}

export async function fetchPublicForm(id: string, signal?: AbortSignal): Promise<PublicForm | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const data = await rpc<PublicForm | null>('get_public_form', { p_id: id }, signal);
  if (!data) return null;
  return { ...data, content: normalizeContent(data.content) };
}

export interface SavePayload {
  id: string;
  formId: string;
  code: string;
  status: ResponseStatus;
  answers: Answers;
  timings: Timings;
  meta: Record<string, unknown>;
  lastPage: number;
  seq: number;
}

export async function saveResponse(p: SavePayload): Promise<string> {
  return rpc<string>('save_response', {
    p_id: p.id,
    p_form_id: p.formId,
    p_code: p.code,
    p_status: p.status,
    p_answers: p.answers,
    p_timings: p.timings,
    p_meta: p.meta,
    p_last_page: p.lastPage,
    p_seq: p.seq,
  });
}
