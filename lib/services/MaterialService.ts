import 'server-only'

import { getSupabaseAdmin } from '@/lib/supabase/server'
import { ApiError } from '@/lib/api/errors'
import { validateMaterialUpload } from '@/lib/materials/file-validation'
import { normalizeTag, validateTag } from '@/lib/tags/tag-management'
import type {
  StudyMaterial,
  MaterialMetadata,
  ContentPreview,
} from '@/lib/types'

type FileType = StudyMaterial['fileType']
type LinkType = 'youtube' | 'url'
type ParsingStatus = 'pending' | 'processing' | 'completed' | 'failed'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The caller sent something bad — routes map this to a 400 rather than a 500. */
export class MaterialValidationError extends Error {
  constructor(message = 'Invalid upload') {
    super(message)
    this.name = 'MaterialValidationError'
  }
}

/**
 * Build the rows for a material's tags, validating first.
 *
 * The rules were enforced only in TagInput, so the API accepted anything a
 * non-browser caller sent: a tag over the column's 100 characters reached
 * Postgres, raised 22001, and (in the update path) took the material's existing
 * tags with it. Normalization used to differ here too — `trim().toLowerCase()`
 * against the client's `normalizeTag`, which also collapses whitespace to
 * hyphens — so the same tag was stored differently depending on the caller.
 *
 * Throws MaterialValidationError, i.e. the caller answers 400 rather than 500.
 */
function tagRows(materialId: string, tags: string[]) {
  // Dedupe after normalization — ["React", "react "] would otherwise produce
  // two identical rows and fail the UNIQUE(material_id, tag) constraint.
  const normalized = new Set<string>()

  for (const tag of tags) {
    const validation = validateTag(tag)
    if (!validation.valid) {
      throw new MaterialValidationError(validation.error ?? 'Invalid tag')
    }
    normalized.add(normalizeTag(tag))
  }

  return Array.from(normalized, (tag) => ({ material_id: materialId, tag }))
}

/**
 * Every column the app renders except `parsed_content`, which runs to hundreds
 * of kilobytes per row (463KB for the largest material in the live database).
 * The embed brings the tags along in the same round trip — they used to cost a
 * second query at ~50-70ms, which is most of what a read here costs at all.
 */
const MATERIAL_COLUMNS =
  'id, user_id, title, file_name, file_type, file_size, file_path, source_url, parsing_status, parsing_error, category, language, created_at, updated_at, material_tags(tag)'

/** Tags as PostgREST returns them from the `material_tags(tag)` embed. */
function embeddedTags(material: any): string[] {
  return Array.isArray(material.material_tags)
    ? material.material_tags.map((t: { tag: string }) => t.tag)
    : []
}

function mapMaterial(material: any, tags: string[]): StudyMaterial {
  return {
    id: material.id,
    userId: material.user_id,
    title: material.title,
    fileName: material.file_name,
    fileType: material.file_type as FileType,
    fileSize: material.file_size,
    filePath: material.file_path ?? null,
    sourceUrl: material.source_url ?? null,
    parsedContent: material.parsed_content ?? null,
    parsingStatus: (material.parsing_status ?? 'pending') as ParsingStatus,
    parsingError: material.parsing_error,
    category: material.category,
    tags,
    language: material.language,
    createdAt: material.created_at,
    updatedAt: material.updated_at,
  }
}

export class MaterialService {
  private static readonly STORAGE_BUCKET = 'study-materials'

  /**
   * Reserve a storage path and hand the browser a signed URL to upload to directly.
   * Bytes must never transit the API route: Vercel rejects request bodies over 4.5MB
   * at the edge, before the handler is even invoked.
   */
  static async createUploadTarget(
    userId: string,
    fileName: string,
    fileSize: number
  ): Promise<{
    materialId: string
    filePath: string
    token: string
    bucket: string
  }> {
    const validation = validateMaterialUpload(fileName, fileSize)
    if (!validation.valid) {
      throw new MaterialValidationError(validation.error)
    }

    const db = getSupabaseAdmin()
    const fileExtension = fileName.split('.').pop()!.toLowerCase()
    const materialId = crypto.randomUUID()
    const filePath = `${userId}/${materialId}/original.${fileExtension}`

    const { data, error } = await db.storage
      .from(this.STORAGE_BUCKET)
      .createSignedUploadUrl(filePath)

    if (error || !data) {
      throw new Error(
        `Could not create upload URL: ${error?.message ?? 'unknown error'}`
      )
    }

    return {
      materialId,
      filePath,
      token: data.token,
      bucket: this.STORAGE_BUCKET,
    }
  }

  /**
   * Record a material for a file the browser has already put in storage. The row is
   * written only once the object is confirmed present, so a browser that dies
   * mid-upload leaves an orphaned object rather than a material that renders broken.
   */
  static async finalizeUpload(
    userId: string,
    materialId: string,
    fileName: string,
    metadata: MaterialMetadata
  ): Promise<StudyMaterial> {
    const db = getSupabaseAdmin()

    // materialId is client-supplied and gets interpolated into a storage path that
    // this method may remove() on failure. Anything but a plain UUID — `../` above
    // all — must never reach that path.
    if (!UUID_PATTERN.test(materialId)) {
      throw new MaterialValidationError('Invalid material id')
    }

    // Extension decides the storage path, so check it before building one.
    const nameCheck = validateMaterialUpload(fileName, 0)
    if (!nameCheck.valid) {
      throw new MaterialValidationError(nameCheck.error)
    }

    // Validate the tags here, not after the material row exists: a rejected tag
    // would otherwise leave a created material behind alongside a 400.
    const tags = tagRows(materialId, metadata.tags ?? [])

    const fileExtension = fileName.split('.').pop()?.toLowerCase() as FileType

    // Re-derive the path rather than accept one from the client: a forged path would
    // point this user's row at somebody else's object.
    const filePath = `${userId}/${materialId}/original.${fileExtension}`

    // Size comes from storage, never from the client — a signed URL bounds only what
    // the client *said* it would send, not what it actually sent.
    const { data: info, error: infoError } = await db.storage
      .from(this.STORAGE_BUCKET)
      .info(filePath)

    if (infoError || !info) {
      throw new MaterialValidationError('Uploaded file not found in storage')
    }

    const fileSize = info.size ?? 0
    const sizeCheck = validateMaterialUpload(fileName, fileSize)
    if (!sizeCheck.valid) {
      await db.storage.from(this.STORAGE_BUCKET).remove([filePath])
      throw new MaterialValidationError(sizeCheck.error)
    }

    const materialData = {
      id: materialId,
      user_id: userId,
      title: metadata.title || fileName.replace(/\.[^/.]+$/, ''),
      file_name: fileName,
      file_type: fileExtension,
      file_size: fileSize,
      file_path: filePath,
      category: metadata.category || null,
      parsing_status: 'pending' as const,
    }

    const { error: dbError } = await db
      .from('study_materials')
      .insert(materialData)
      .select()
      .single()

    if (dbError) {
      await db.storage.from(this.STORAGE_BUCKET).remove([filePath])
      throw new Error(`Database error: ${dbError.message}`)
    }

    if (tags.length > 0) {
      // Checked, not fired and forgotten: this used to swallow its error, so the
      // route answered 201 and getMaterial honestly reported `tags: []` — a
      // creation that looked successful with its tags quietly gone.
      const { error: tagError } = await db.from('material_tags').insert(tags)
      if (tagError) {
        throw new Error(`Failed to insert tags: ${tagError.message}`)
      }
    }

    return this.getMaterial(materialId)
  }

  /** Create a link-based material (YouTube / web URL) — no file upload. */
  static async createLinkMaterial(
    userId: string,
    sourceUrl: string,
    fileType: LinkType,
    metadata: MaterialMetadata
  ): Promise<StudyMaterial> {
    const db = getSupabaseAdmin()
    const materialId = crypto.randomUUID()

    // Before the material row, so a rejected tag doesn't leave one behind.
    const tags = tagRows(materialId, metadata.tags ?? [])

    const materialData = {
      id: materialId,
      user_id: userId,
      title: metadata.title?.trim() || sourceUrl,
      file_name: sourceUrl,
      file_type: fileType,
      file_size: 0,
      file_path: null,
      source_url: sourceUrl,
      category: metadata.category || null,
      parsing_status: 'pending' as const,
    }

    const { error: dbError } = await db
      .from('study_materials')
      .insert(materialData)
      .select()
      .single()

    if (dbError) {
      throw new Error(`Database error: ${dbError.message}`)
    }

    if (tags.length > 0) {
      // Checked, not fired and forgotten — see finalizeUpload.
      const { error: tagError } = await db.from('material_tags').insert(tags)
      if (tagError) {
        throw new Error(`Failed to insert tags: ${tagError.message}`)
      }
    }

    return this.getMaterial(materialId)
  }

  /**
   * One material, without its text. `parsedContent` comes back null — nothing
   * that reads a material for its metadata (create, update, parse, ownership)
   * has ever used the text, and selecting it made every one of those reads carry
   * the whole document.
   *
   * The one screen that shows the text uses `getMaterialWithPreview`.
   */
  static async getMaterial(materialId: string): Promise<StudyMaterial> {
    const db = getSupabaseAdmin()
    const { data: material, error } = await db
      .from('study_materials')
      .select(MATERIAL_COLUMNS)
      .eq('id', materialId)
      .single()

    if (error || !material) {
      throw new Error('Material not found')
    }

    return mapMaterial(material, embeddedTags(material))
  }

  /**
   * The material detail screen's read: the material plus the opening paragraphs
   * of its text.
   *
   * The screen only ever renders the first few paragraphs and a count of the
   * rest, but the route used to hand the browser the entire document to do it —
   * up to 463KB of JSON for about 2KB of rendered text. The text is still
   * fetched from Postgres (there is no way to slice it in a PostgREST select),
   * so this trims the browser hop, which is the slow one.
   */
  static async getMaterialWithPreview(
    materialId: string,
    maxParagraphs = 5
  ): Promise<{ material: StudyMaterial; preview: ContentPreview }> {
    const db = getSupabaseAdmin()
    const { data: material, error } = await db
      .from('study_materials')
      .select(`${MATERIAL_COLUMNS}, parsed_content`)
      .eq('id', materialId)
      .single()

    if (error || !material) {
      throw new Error('Material not found')
    }

    const paragraphs = ((material as any).parsed_content ?? '')
      .split('\n\n')
      .filter((p: string) => p.trim().length > 0)

    return {
      material: mapMaterial(material, embeddedTags(material)),
      preview: {
        paragraphs: paragraphs.slice(0, maxParagraphs),
        totalParagraphs: paragraphs.length,
      },
    }
  }

  /** Cheap ownership lookup — avoids fetching the full material just to authz. */
  /**
   * Just the storage path. Delete and download both used getMaterial for this,
   * which is `select('*')` plus a second query for tags — up to half a megabyte
   * of document text fetched to read one string.
   */
  static async getMaterialFilePath(materialId: string): Promise<string | null> {
    const db = getSupabaseAdmin()
    const { data } = await db
      .from('study_materials')
      .select('file_path')
      .eq('id', materialId)
      .single()
    return data?.file_path ?? null
  }

  static async listMaterials(userId: string): Promise<StudyMaterial[]> {
    const db = getSupabaseAdmin()
    // List view never renders parsed_content (can be megabytes) — omit it.
    const { data: materials, error } = await db
      .from('study_materials')
      .select(MATERIAL_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    if (error) {
      throw new Error(`Failed to list materials: ${error.message}`)
    }

    return materials.map((material) =>
      mapMaterial(material, embeddedTags(material))
    )
  }

  /**
   * Edit a material's metadata.
   *
   * Scoped by `user_id`, so the UPDATE *is* the ownership check — this used to be
   * a separate SELECT in the route, and the result a third SELECT afterwards.
   * Renaming a material cost six round trips at ~50-70ms each; it now costs two,
   * or four when tags change.
   *
   * A material that isn't the caller's is reported missing rather than
   * forbidden, so the route can't be used to probe for other people's ids.
   */
  static async updateMaterial(
    materialId: string,
    userId: string,
    updates: Partial<StudyMaterial>
  ): Promise<StudyMaterial> {
    const db = getSupabaseAdmin()

    // Validate the tags before writing anything: a rejected tag must not leave
    // a half-applied edit behind.
    const rows =
      updates.tags !== undefined ? tagRows(materialId, updates.tags) : null

    const updateData: {
      title?: string
      category?: string | null
      updated_at: string
    } = {
      // Always present so the payload is never empty (PostgREST rejects that)
      // when only the tags are changing. The table's BEFORE UPDATE trigger
      // overwrites it with NOW() regardless.
      updated_at: new Date().toISOString(),
    }
    if (updates.title) updateData.title = updates.title
    if (updates.category !== undefined) updateData.category = updates.category

    const { data: material, error } = await db
      .from('study_materials')
      .update(updateData)
      .eq('id', materialId)
      .eq('user_id', userId)
      .select(MATERIAL_COLUMNS)
      .maybeSingle()

    if (error) {
      throw new Error(`Update failed: ${error.message}`)
    }
    if (!material) {
      throw new ApiError('Material not found', 404)
    }

    if (rows === null) {
      return mapMaterial(material, embeddedTags(material))
    }

    // Replace the tag set. The delete commits on its own, so the rows were built
    // above — a rejected tag here would otherwise leave the material with none
    // at all and the caller holding a 500.
    await db.from('material_tags').delete().eq('material_id', materialId)

    if (rows.length > 0) {
      const { error: tagError } = await db.from('material_tags').insert(rows)
      if (tagError) {
        throw new Error(`Failed to insert tags: ${tagError.message}`)
      }
    }

    // The tags are the ones just written — no need to read them back.
    return mapMaterial(
      material,
      rows.map((r) => r.tag)
    )
  }

  /**
   * Delete a material and its stored files.
   *
   * The lookup is scoped by `user_id`, so finding the row *is* the ownership
   * check — the route used to make a separate SELECT for the owner and this
   * method another for the path, two queries reading two columns of one row.
   */
  static async deleteMaterial(
    materialId: string,
    userId: string
  ): Promise<void> {
    const db = getSupabaseAdmin()

    const { data: row } = await db
      .from('study_materials')
      .select('file_path')
      .eq('id', materialId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!row) {
      throw new ApiError('Material not found', 404)
    }

    const filePath = row.file_path

    // Link materials (youtube/url) have no stored file to remove.
    if (filePath) {
      const extractedPath = filePath.replace(/original\.\w+$/, 'extracted.txt')
      const { error: storageError } = await db.storage
        .from(this.STORAGE_BUCKET)
        .remove([filePath, extractedPath])

      // Stop before dropping the row. These errors used to be discarded, so a
      // failed removal left the file behind while its only reference vanished —
      // the bucket still holds one such orphan, and the privacy policy promises
      // the original goes with the material. Better to fail and be retried.
      if (storageError) {
        throw new Error(
          `Delete failed: could not remove stored files: ${storageError.message}`
        )
      }
    }

    const { error } = await db
      .from('study_materials')
      .delete()
      .eq('id', materialId)
      .eq('user_id', userId)

    if (error) {
      throw new Error(`Delete failed: ${error.message}`)
    }
  }

  static async downloadMaterial(materialId: string): Promise<Blob> {
    const db = getSupabaseAdmin()
    const filePath = await this.getMaterialFilePath(materialId)

    if (!filePath) {
      throw new Error('Material has no stored file (link-based source)')
    }

    const { data, error } = await db.storage
      .from(this.STORAGE_BUCKET)
      .download(filePath)

    if (error || !data) {
      throw new Error(`Download failed: ${error?.message ?? 'unknown'}`)
    }

    return data
  }
}
