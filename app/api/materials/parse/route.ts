import { NextRequest, NextResponse } from 'next/server'
import { MaterialParser } from '@/lib/services/MaterialParser'
import { MaterialService } from '@/lib/services/MaterialService'
import { getSupabaseAdmin } from '@/lib/supabase/server'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

// Without this the platform's default cut the function off before
// MaterialParser's own timeout could fire, so the catch that writes
// parsing_status: 'failed' never ran and the material sat in 'processing',
// unretryable for five minutes. 60 rather than more because that is the ceiling
// this project is known to deploy under (app/api/materials/route.ts uses it);
// PARSING_TIMEOUT is set below it so the internal timeout is the one that wins.
export const maxDuration = 60

export async function POST(request: NextRequest) {
  let _materialId: string | undefined = undefined
  try {
    // Get user ID from session
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    // Get material ID from request
    const body = await request.json()
    const { materialId } = body
    // keep materialId in scope for improved error logs
    _materialId = materialId

    if (!materialId) {
      return NextResponse.json(
        { error: 'Material ID is required' },
        { status: 400 }
      )
    }

    // Get material details
    const material = await MaterialService.getMaterial(materialId)

    // Check authorization
    if (material.userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Check if already parsed
    if (material.parsingStatus === 'completed') {
      // The text is deliberately not echoed back: the caller reloads the
      // material afterwards either way, and this used to return the entire
      // document (463KB for the largest one here) to a client that drops it.
      return NextResponse.json(
        { message: 'Material already parsed' },
        { status: 200 }
      )
    }

    // A parse can die without cleanup (platform timeout, OOM, deploy) — treat
    // a fresh 'processing' as busy, but let a stale one be retried instead of
    // wedging the material forever.
    if (material.parsingStatus === 'processing') {
      const ageMs = Date.now() - new Date(material.updatedAt).getTime()
      if (ageMs < 5 * 60 * 1000) {
        return NextResponse.json(
          { error: 'Parsing is already in progress' },
          { status: 409 }
        )
      }
    }

    // Update status to processing
    const db = getSupabaseAdmin()
    await db
      .from('study_materials')
      .update({ parsing_status: 'processing' })
      .eq('id', materialId)

    try {
      const isLink =
        material.fileType === 'youtube' || material.fileType === 'url'

      let parsedContent
      if (isLink) {
        // Link materials (youtube/url) have no stored file — parse from source URL.
        if (!material.sourceUrl) {
          throw new Error('Material is missing its source URL')
        }
        parsedContent = await MaterialParser.parseLink(
          material.sourceUrl,
          material.fileType as 'youtube' | 'url'
        )
      } else {
        // Download file from storage
        const fileBlob = await MaterialService.downloadMaterial(materialId)
        const buffer = await fileBlob.arrayBuffer()

        // Parse the file
        parsedContent = await MaterialParser.parseMaterial(
          buffer,
          material.fileType as
            | 'pdf'
            | 'txt'
            | 'md'
            | 'pptx'
            | 'png'
            | 'jpg'
            | 'jpeg',
          material.fileSize
        )
      }

      // Validate parsed content
      if (!MaterialParser.validateParsedContent(parsedContent)) {
        throw new Error('Parsed content is empty or invalid')
      }

      // Update database with parsed content and detected language
      const { error: updateError } = await db
        .from('study_materials')
        .update({
          parsed_content: parsedContent.text,
          language: parsedContent.language || null,
          parsing_status: 'completed',
          parsing_error: null,
          // Concepts are derived from this text and cached (see
          // add_material_concepts.sql). New text means the cache is stale, and
          // NULL is what tells GraphService to extract again.
          concepts: null,
        })
        .eq('id', materialId)

      if (updateError) {
        // The message below ends up user-visible (stored as parsing_error and
        // returned as `details`) — keep postgres internals out of it.
        console.error('Failed to save parsed content:', updateError, {
          materialId,
        })
        throw new Error('Failed to save parsed content')
      }

      // Store extracted text in storage (optional backup) — file materials only.
      if (material.filePath) {
        const extractedPath = material.filePath.replace(
          /original\.\w+$/,
          'extracted.txt'
        )
        await db.storage
          .from('study-materials')
          .upload(extractedPath, parsedContent.text, {
            contentType: 'text/plain',
            upsert: true,
          })
      }

      // `text` is not returned. No caller has ever read it — all four of them
      // reload the material (or just check response.ok) — and echoing it back
      // doubled the cost of parsing a large document for nothing.
      return NextResponse.json(
        {
          message: 'Parsing completed successfully',
          parsedContent: {
            metadata: parsedContent.metadata,
            summary: MaterialParser.extractSummary(parsedContent),
          },
        },
        { status: 200 }
      )
    } catch (parseError) {
      // Update status to failed
      const errorMessage =
        parseError instanceof Error
          ? parseError.message
          : 'Unknown parsing error'

      await db
        .from('study_materials')
        .update({
          parsing_status: 'failed',
          parsing_error: errorMessage,
        })
        .eq('id', materialId)

      return NextResponse.json(
        {
          error: 'Parsing failed',
          details: errorMessage,
        },
        { status: 500 }
      )
    }
  } catch (error) {
    console.error('Parse material error:', error, { materialId: _materialId })
    return errorResponse(error, 'Failed to parse material')
  }
}
