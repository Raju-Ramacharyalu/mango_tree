import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Camera, CheckCircle2, RefreshCw, Upload, User, X } from 'lucide-react'
import { supabase } from '@/services/supabase'
import { PRIVATE_ASSETS_BUCKET } from '@/modules/exams/printBranding'
import type { FacultyProfileSummary } from '@/types/facultyPortal'

function compressPortraitToJpeg(source: HTMLImageElement | HTMLVideoElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth
    const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight
    const maxDim = 900
    const scale = Math.min(1, maxDim / Math.max(srcW || 1, srcH || 1))
    const w = Math.max(1, Math.round(srcW * scale))
    const h = Math.max(1, Math.round(srcH * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return reject(new Error('Canvas context unavailable'))
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(source, 0, 0, w, h)
    canvas.toBlob(
      (blob) => {
        if (!blob) return reject(new Error('Failed to encode JPEG'))
        resolve(blob)
      },
      'image/jpeg',
      0.86
    )
  })
}

export function buildStaffPhotoStoragePath(institutionId: string, employeeCode: string): string {
  const safeStem = employeeCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')
  return `${institutionId}/staff/${safeStem}.jpg`
}

export function FacultyPhotoUploadModal({
  institutionId,
  faculty,
  currentPhotoUrl,
  isPreviewMode,
  onClose,
  onUploaded,
}: {
  institutionId: string
  faculty: FacultyProfileSummary
  currentPhotoUrl: string | null
  isPreviewMode: boolean
  onClose: () => void
  onUploaded: () => void
}) {
  const queryClient = useQueryClient()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [cameraActive, setCameraActive] = useState(false)
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    setCameraActive(false)
  }

  const startCamera = async () => {
    try {
      setErrorMsg(null)
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
      streamRef.current = stream
      setCameraActive(true)
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          videoRef.current.play().catch(() => {})
        }
      }, 60)
    } catch {
      setErrorMsg('Camera access unavailable. Use "Choose Photo" to pick or snap from your gallery.')
    }
  }

  const captureFrame = async () => {
    if (!videoRef.current) return
    try {
      const blob = await compressPortraitToJpeg(videoRef.current)
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewBlob(blob)
      setPreviewUrl(URL.createObjectURL(blob))
      stopCamera()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Capture failed')
    }
  }

  const handleFilePick = (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Photo must be under 5 MB.')
      return
    }
    setErrorMsg(null)
    const tempUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = async () => {
      try {
        const blob = await compressPortraitToJpeg(img)
        if (previewUrl) URL.revokeObjectURL(previewUrl)
        setPreviewBlob(blob)
        setPreviewUrl(URL.createObjectURL(blob))
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not process image')
      } finally {
        URL.revokeObjectURL(tempUrl)
      }
    }
    img.onerror = () => {
      URL.revokeObjectURL(tempUrl)
      setErrorMsg('Unsupported image format. Please choose a JPG, PNG, or WebP photo.')
    }
    img.src = tempUrl
  }

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!previewBlob) throw new Error('Select or capture a passport photo first.')
      const storagePath = buildStaffPhotoStoragePath(institutionId, faculty.employee_code)
      const { error: upErr } = await supabase.storage
        .from(PRIVATE_ASSETS_BUCKET)
        .upload(storagePath, previewBlob, { upsert: true, contentType: 'image/jpeg' })
      if (upErr) throw new Error(`Photo upload failed: ${upErr.message}`)

      const { error: rpcErr } = await supabase.rpc('update_my_staff_photo', {
        p_institution_id: institutionId,
        p_photo_url: storagePath,
        p_staff_profile_id: isPreviewMode ? faculty.id : null,
      })
      if (rpcErr) throw rpcErr
    },
    onSuccess: () => {
      stopCamera()
      queryClient.invalidateQueries({ queryKey: ['faculty_self_photo', institutionId, faculty.id] })
      queryClient.invalidateQueries({ queryKey: ['staff-profiles', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_directory', institutionId] })
      queryClient.invalidateQueries({ queryKey: ['faculty_staff_360_profile', institutionId] })
      onUploaded()
      onClose()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Could not save photo'),
  })

  const activePreview = previewUrl || currentPhotoUrl

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-md overflow-hidden">
        <div className="px-5 py-3.5 mt-indigo-hero text-white flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
              Staff ID &amp; 360° Portrait
            </p>
            <h2 className="text-sm font-extrabold">{faculty.full_name} ({faculty.employee_code})</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera()
              onClose()
            }}
            className="text-indigo-200 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-600 leading-relaxed">
            Upload a clear front-facing portrait on a light background. It automatically updates your{' '}
            <strong>Staff ID Card</strong>, <strong>Faculty Directory</strong>, and{' '}
            <strong>360° Appraisal Dossier</strong>.
          </p>

          <div className="flex flex-col items-center gap-3">
            {cameraActive ? (
              <div className="w-full flex flex-col items-center gap-2">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-48 h-60 object-cover rounded-xl border-2 border-indigo-400 bg-black"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void captureFrame()}
                    className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-bold text-white hover:bg-emerald-700"
                  >
                    Capture Photo
                  </button>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700"
                  >
                    Cancel Camera
                  </button>
                </div>
              </div>
            ) : (
              <div className="h-44 w-36 rounded-2xl bg-slate-100 border-2 border-dashed border-amber-300 overflow-hidden flex items-center justify-center shadow-xs">
                {activePreview ? (
                  <img
                    src={activePreview}
                    alt={faculty.full_name}
                    className="h-full w-full object-cover object-top"
                  />
                ) : (
                  <div className="text-center text-slate-400 space-y-1">
                    <User className="h-10 w-10 mx-auto" />
                    <p className="text-[10px] font-semibold">No Photo Yet</p>
                  </div>
                )}
              </div>
            )}

            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleFilePick(f)
                e.target.value = ''
              }}
            />

            {!cameraActive && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Choose Photo
                </button>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-2 font-semibold text-indigo-800 hover:bg-indigo-100"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Take Selfie / Camera
                </button>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                stopCamera()
                onClose()
              }}
              className="rounded-lg border border-slate-300 px-3.5 py-2 font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              disabled={!previewBlob || uploadMutation.isPending}
              onClick={() => uploadMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1A1C4B] px-4 py-2 font-bold text-white hover:bg-indigo-900 disabled:opacity-40"
            >
              {uploadMutation.isPending ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" /> Saving...
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-amber-300" /> Save Profile Photo
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
