import { NextRequest, NextResponse } from 'next/server'
import { MaterialService } from '@/lib/services/MaterialService'
import { errorResponse } from '@/lib/api/response'
import { getAuthenticatedUser, unauthorized } from '@/lib/auth/require-user'

type RouteParams = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { id } = await params
    const { material, preview } =
      await MaterialService.getMaterialWithPreview(id)

    if (material.userId !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    return NextResponse.json({ material, preview }, { status: 200 })
  } catch (error) {
    console.error('Get material error:', error)
    return NextResponse.json({ error: 'Material not found' }, { status: 404 })
  }
}

// PUT /api/materials/:id - Update material
export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { id } = await params
    const body = await request.json()
    const { title, category } = body

    // Same coercion as POST /api/materials — a non-array here used to reach
    // updateMaterial, which deletes the old tags before choking on the value.
    const rawTags = body.tags
    const tags = Array.isArray(rawTags)
      ? rawTags.map((t: unknown) => String(t).trim()).filter(Boolean)
      : typeof rawTags === 'string'
        ? rawTags
            .split(',')
            .map((t: string) => t.trim())
            .filter(Boolean)
        : undefined

    // updateMaterial is scoped by the caller — the UPDATE itself is the
    // ownership check, and it throws a 404 rather than confirming that someone
    // else's id exists.
    const material = await MaterialService.updateMaterial(id, user.id, {
      title,
      category,
      tags,
    })

    return NextResponse.json({ material }, { status: 200 })
  } catch (error) {
    console.error('Update material error:', error)
    return errorResponse(error, 'Failed to update material')
  }
}

// DELETE /api/materials/:id - Delete material
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return unauthorized()

    const { id } = await params
    await MaterialService.deleteMaterial(id, user.id)

    return NextResponse.json(
      { message: 'Material deleted successfully' },
      { status: 200 }
    )
  } catch (error) {
    console.error('Delete material error:', error)
    return errorResponse(error, 'Failed to delete material')
  }
}
