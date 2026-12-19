import { NextResponse } from 'next/server'

import { parseSection } from '../../../lib/sections'
import { getAuthContext } from '../../../lib/supabase/route-auth'

// Cap payload size: history rows carry full item JSON, so unbounded reads grow forever.
const HISTORY_LIMIT = 200

const HISTORY_COLUMNS = 'uid_generate, input_file_name, record_name, log_time, final_output, stock_mode, section'

/**
 * For the history list: only the counted lines. Older photo-read records carry every catalog
 * line, most of them blank, which made the list several MB. Opening a record to edit fetches it
 * whole with ?uid=.
 */
function countedLinesOnly(finalOutput: unknown) {
  if (!finalOutput || typeof finalOutput !== 'object' || Array.isArray(finalOutput)) return finalOutput
  const root = finalOutput as { items?: unknown }
  if (!Array.isArray(root.items)) return finalOutput
  return {
    ...root,
    items: root.items.filter((item) => item && typeof item === 'object' && typeof (item as { quantity?: unknown }).quantity === 'number'),
  }
}

export async function GET(request: Request) {
  const auth = await getAuthContext()
  if (auth instanceof NextResponse) {
    return auth
  }

  // ?uid=… : one record, whole, for opening it in the editor.
  const uid = new URL(request.url).searchParams.get('uid')?.trim() || null

  try {
    const eventsQuery = auth.supabase
      .from('event_generate')
      .select(HISTORY_COLUMNS)
    const [eventsResult, pushResult] = await Promise.all([
      uid
        ? eventsQuery.eq('uid_generate', uid).limit(1)
        // Stock Close records live in this table too; the Stock In history never shows them.
        : eventsQuery
          .or('stock_mode.is.null,stock_mode.neq.closing_check')
          .order('log_time', { ascending: false })
          .limit(HISTORY_LIMIT),
      uid
        ? auth.supabase.from('event_push').select('uid_generate').eq('uid_generate', uid)
        : auth.supabase.from('event_push').select('uid_generate'),
    ])

    const { data: events, error: eventsError } = eventsResult
    const { data: pushEvents, error: pushError } = pushResult

    if (eventsError) {
      return NextResponse.json(
        {
          error: 'Failed to fetch transcription history.',
          details: eventsError.message,
        },
        { status: 400 }
      )
    }

    if (pushError) {
      return NextResponse.json(
        {
          error: 'Failed to fetch push history.',
          details: pushError.message,
        },
        { status: 400 }
      )
    }

    const pushedUids = new Set(pushEvents?.map((e) => e.uid_generate) || [])

    // Combine data
    const history = (events || []).map((event: any) => ({
      uid_generate: event.uid_generate,
      timestamp: event.log_time,
      filename: event.record_name ?? event.input_file_name,
      transcriptionData: uid ? event.final_output : countedLinesOnly(event.final_output),
      stockMode: event.stock_mode,
      section: parseSection(event.section) ?? 'fruit',
      isPushed: pushedUids.has(event.uid_generate),
    }))

    return NextResponse.json(
      {
        history,
        count: history.length,
      },
      {
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    )
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Internal server error.',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    )
  }
}

export async function DELETE(request: Request) {
  const auth = await getAuthContext()
  if (auth instanceof NextResponse) {
    return auth
  }

  let payload: unknown

  try {
    payload = await request.json()
  } catch {
    return NextResponse.json({ error: 'Request body must be valid JSON.' }, { status: 400 })
  }

  const uidGenerate =
    payload && typeof payload === 'object' && typeof (payload as { uid_generate?: unknown }).uid_generate === 'string'
      ? (payload as { uid_generate: string }).uid_generate.trim()
      : ''

  if (!uidGenerate) {
    return NextResponse.json({ error: 'uid_generate is required.' }, { status: 400 })
  }

  try {
    const { error } = await auth.supabase
      .from('event_generate')
      .delete()
      .eq('uid_generate', uidGenerate)

    if (error) {
      return NextResponse.json(
        {
          error: 'Failed to delete transcription history record.',
          details: error.message,
        },
        { status: 400 },
      )
    }

    return NextResponse.json({ success: true, uid_generate: uidGenerate })
  } catch (error) {
    return NextResponse.json(
      {
        error: 'Internal server error.',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 },
    )
  }
}
