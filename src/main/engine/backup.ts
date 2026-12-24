/**
 * One file that holds the settings and the queue.
 *
 * The queue is the only thing in Nazzel that cannot be rebuilt from somewhere
 * else: a hundred links someone collected over an evening are gone if the app
 * is uninstalled, the profile is reset, or the machine is replaced. This is the
 * way out and the way back in.
 *
 * Two rules decide everything here:
 *
 *  - the file is not trusted. It may have been edited by hand, written by an
 *    older build, or not be a Nazzel backup at all. Every field is checked, and
 *    a row that makes no sense is counted and skipped instead of imported.
 *  - importing never deletes and never doubles. A link already in the queue is
 *    not added again, and importing the same file twice changes nothing.
 */
import * as fs from 'node:fs'
import type { Job, JobKind, JobStatus, Settings } from './types.js'
import { normalizeSettings } from './settings.js'
import { bi } from '../../shared/i18n-error.js'
import { hostOf } from './util.js'

export const BACKUP_KIND = 'nazzel-backup'
export const BACKUP_VERSION = 1
/** A queue of a hundred thousand rows is not a backup, it is a mistake. */
export const MAX_BACKUP_JOBS = 20_000

/** What a backup row carries: enough to rebuild the job, nothing that goes stale. */
export interface BackupJob {
  url: string
  kind: JobKind
  title: string | null
  status: JobStatus
  filePath: string | null
  totalBytes: number | null
  downloadedBytes: number
  connections: number | null
  formatId: string | null
  formatLabel: string | null
  extractAudioTo: 'mp3' | 'm4a' | null
  audioBitrateKbps: number | null
  scope: 'single' | 'playlist'
  playlistTitle: string | null
  playlistCount: number | null
  playlistItems: number[] | null
  subtitleLangs: string[] | null
  subtitleAuto: boolean
  subtitleFiles: string[]
  fileCount: number
  folder: string | null
  archive: boolean
  mediaFiles: string[]
  referer: string | null
  transcribe: boolean
  createdAt: number | null
  startAt: number | null
  finishedAt: number | null
  alreadyDownloaded: boolean
}

export interface Backup {
  kind: typeof BACKUP_KIND
  version: number
  exportedAt: string
  appVersion: string
  settings: Partial<Settings>
  jobs: BackupJob[]
}

export type ParseResult = { ok: true; backup: Backup } | { ok: false; reason: string }

/**
 * The row as it goes into the file. Speed, the ETA, the last error and the
 * explanations the rows carry are left out on purpose: they describe a moment
 * on this machine, and on another one they would be a claim that is not true.
 */
export function backupJob(job: Job): BackupJob {
  return {
    url: job.url,
    kind: job.kind === 'video' ? 'video' : 'file',
    title: job.title || null,
    status: job.status,
    filePath: job.filePath ?? null,
    totalBytes: job.totalBytes ?? null,
    downloadedBytes: job.downloadedBytes ?? 0,
    connections: job.connections ?? null,
    formatId: job.formatId ?? null,
    formatLabel: job.formatLabel ?? null,
    extractAudioTo: job.extractAudioTo ?? null,
    audioBitrateKbps: job.audioBitrateKbps ?? null,
    scope: job.scope === 'playlist' ? 'playlist' : 'single',
    playlistTitle: job.playlistTitle ?? null,
    playlistCount: job.playlistCount ?? null,
    playlistItems: job.playlistItems ?? null,
    subtitleLangs: job.subtitleLangs ?? null,
    subtitleAuto: job.subtitleAuto === true,
    subtitleFiles: job.subtitleFiles ?? [],
    fileCount: job.fileCount ?? 0,
    folder: job.folder ?? null,
    archive: job.archive === true,
    mediaFiles: job.mediaFiles ?? [],
    referer: job.referer ?? null,
    transcribe: job.transcribe === true,
    createdAt: job.createdAt ?? null,
    startAt: job.startAt ?? null,
    finishedAt: job.finishedAt ?? null,
    alreadyDownloaded: job.alreadyDownloaded === true
  }
}

/**
 * The settings as they go into the file. The bridge token stays behind: it is a
 * bearer secret for a loopback port on this machine, and a plain JSON file on a
 * USB stick is the last place it should be.
 */
export function backupSettings(settings: Settings): Partial<Settings> {
  const copy: Partial<Settings> = { ...settings }
  delete copy.bridgeToken
  return copy
}

export function makeBackup(
  settings: Settings,
  jobs: Job[],
  appVersion: string,
  now: number = Date.now()
): Backup {
  return {
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    appVersion,
    settings: backupSettings(settings),
    jobs: jobs.slice(0, MAX_BACKUP_JOBS).map(backupJob)
  }
}

function fail(en: string, ar: string): ParseResult {
  return { ok: false, reason: bi(ar, en) }
}

export function parseBackup(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return fail(
      'That file is not a Nazzel backup: it is not valid JSON.',
      'الملف ده مش نسخة احتياطية من نزّل — محتواه مش JSON سليم.'
    )
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fail('That file is not a Nazzel backup.', 'الملف ده مش نسخة احتياطية من نزّل.')
  }
  const object = raw as Record<string, unknown>
  if (object['kind'] !== BACKUP_KIND) {
    return fail(
      'That file is not a Nazzel backup. Pick the file Nazzel wrote with "Save a backup".',
      'الملف ده مش نسخة احتياطية من نزّل. اختار الملف اللي نزّل كتبه بـ«احفظ نسخة».'
    )
  }
  const version = Number(object['version'])
  if (!Number.isFinite(version) || version < 1) {
    return fail('That backup does not say which version wrote it.', 'النسخة الاحتياطية دي مش مكتوب فيها رقم النسخة.')
  }
  if (version > BACKUP_VERSION) {
    return fail(
      'That backup was written by a newer Nazzel. Update the app, then import it.',
      'النسخة الاحتياطية دي مكتوبة بنسخة أحدث من نزّل. حدّث البرنامج وبعدين استوردها.'
    )
  }
  const jobs = object['jobs']
  if (!Array.isArray(jobs)) {
    return fail('That backup holds no queue.', 'النسخة الاحتياطية دي مفيهاش قائمة تحميل.')
  }
  if (jobs.length > MAX_BACKUP_JOBS) {
    return fail(
      `That backup holds ${jobs.length} rows, more than the ${MAX_BACKUP_JOBS} a queue can take.`,
      `النسخة الاحتياطية دي فيها ${jobs.length} سطر، أكتر من ${MAX_BACKUP_JOBS} اللي القائمة تقدر تشيلهم.`
    )
  }
  const settings = object['settings']
  return {
    ok: true,
    backup: {
      kind: BACKUP_KIND,
      version,
      exportedAt: typeof object['exportedAt'] === 'string' ? object['exportedAt'] : '',
      appVersion: typeof object['appVersion'] === 'string' ? object['appVersion'] : '',
      settings:
        settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Partial<Settings>) : {},
      jobs: jobs as BackupJob[]
    }
  }
}

/**
 * The note a finished row carries when the file it points at is not here. It is
 * the same sentence for a queue read back from disk and for a backup made on
 * another machine, because it is the same fact.
 */
export function missingFileNote(saved: string[], exists: (file: string) => boolean = fs.existsSync): string | null {
  if (saved.length === 0) return null
  const missing = saved.filter((file) => !exists(file))
  if (missing.length === 0) return null
  if (missing.length === saved.length) {
    return bi(
      'مش لاقي الملف على الجهاز دلوقتي — يمكن اتنقل أو اتمسح، أو الدرايف مش موصول.',
      'The file is not on this machine right now — it may have been moved or deleted, or the drive is not connected.'
    )
  }
  return bi(
    `${missing.length} من ${saved.length} ملف مش موجودين على الجهاز دلوقتي.`,
    `${missing.length} of ${saved.length} files are not on this machine right now.`
  )
}

export interface ImportOptions {
  backup: Backup
  /** Links already in the queue, in any state. A backup must not double one. */
  existingUrls: Set<string>
  /** The settings this copy of the app is running with. */
  current: Settings
  now: number
  makeId: () => string
  dirExists?: (dir: string) => boolean
  fileExists?: (file: string) => boolean
}

export interface ImportResult {
  jobs: Job[]
  settings: Settings
  /** Rows that were in the file but not imported: no link, or already queued. */
  skipped: number
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

function finite(value: unknown): number | null {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function positiveInt(value: unknown): number | null {
  const number = finite(value)
  return number === null ? null : Math.max(1, Math.round(number))
}

function list(value: unknown, kind: 'number' | 'string', cap: number): Array<string | number> | null {
  if (!Array.isArray(value)) return null
  const items = value
    .slice(0, cap)
    .map((item) => (kind === 'number' ? Number(item) : typeof item === 'string' ? item : null))
    .filter((item): item is number | string => item !== null && (typeof item === 'number' ? Number.isFinite(item) : true))
  return items.length > 0 ? items : null
}

function strings(value: unknown, cap = 100): string[] {
  const items = list(value, 'string', cap)
  return Array.isArray(items) ? (items as string[]) : []
}

/**
 * One row from the file, as a job this queue can hold.
 *
 * A row that was finished comes back finished, with the files it names, and the
 * row says so plainly when those files are not on this machine. Everything else
 * comes back waiting: a half-finished download belongs to the machine it was
 * started on, and its partial file did not travel, so it starts again here.
 */
export function importJob(raw: BackupJob, id: string, now: number, fileExists: (file: string) => boolean): Job | null {
  const url = typeof raw?.url === 'string' ? raw.url.trim() : ''
  if (!/^https?:\/\//i.test(url)) return null
  const completed = raw.status === 'completed'
  const kind: JobKind = raw.kind === 'video' ? 'video' : 'file'
  const filePath = completed ? text(raw.filePath) : null
  const mediaFiles = completed ? strings(raw.mediaFiles, 500).filter((file) => file.length > 0) : []
  const saved = mediaFiles.length > 0 ? mediaFiles : filePath ? [filePath] : []
  const startAt = finite(raw.startAt)
  return {
    id,
    url,
    kind,
    status: completed ? 'completed' : 'queued',
    title: text(raw.title) || hostOf(url) || url,
    host: hostOf(url),
    filePath,
    totalBytes: completed ? finite(raw.totalBytes) : null,
    downloadedBytes: completed ? Math.max(0, finite(raw.downloadedBytes) ?? 0) : 0,
    speed: 0,
    etaSeconds: null,
    connections: Math.min(16, Math.max(1, positiveInt(raw.connections) ?? 8)),
    formatId: text(raw.formatId),
    formatLabel: text(raw.formatLabel),
    extractAudioTo: raw.extractAudioTo === 'mp3' || raw.extractAudioTo === 'm4a' ? raw.extractAudioTo : null,
    audioBitrateKbps: positiveInt(raw.audioBitrateKbps),
    scope: raw.scope === 'playlist' ? 'playlist' : 'single',
    playlistTitle: text(raw.playlistTitle),
    playlistCount: positiveInt(raw.playlistCount),
    playlistItems: (list(raw.playlistItems, 'number', 5000) as number[] | null) ?? null,
    subtitleLangs: (list(raw.subtitleLangs, 'string', 50) as string[] | null) ?? null,
    subtitleAuto: raw.subtitleAuto === true,
    subtitleFiles: completed ? strings(raw.subtitleFiles, 200) : [],
    fileCount: completed ? Math.max(0, finite(raw.fileCount) ?? 0) : 0,
    folder: text(raw.folder),
    archive: raw.archive === true,
    mediaFiles,
    referer: text(raw.referer) && /^https?:\/\//i.test(raw.referer as string) ? (raw.referer as string) : null,
    transcribe: raw.transcribe === true,
    transcriptFiles: [],
    transcriptWarning: null,
    error: null,
    alreadyDownloaded: completed && raw.alreadyDownloaded === true,
    note: completed ? missingFileNote(saved, fileExists) : null,
    createdAt: finite(raw.createdAt) ?? now,
    startAt: startAt !== null && startAt > now ? startAt : null,
    finishedAt: completed ? finite(raw.finishedAt) ?? now : null,
    resumable: kind === 'file'
  }
}

/**
 * What importing this file would do, without touching anything.
 *
 * The settings travel too, with two exceptions that are not negotiable: the
 * bridge token stays this machine's, and a download folder that does not exist
 * here is ignored in favour of the one that does. Saving into nothing is worse
 * than saving somewhere the person did not choose.
 */
export function mergeImport(options: ImportOptions): ImportResult {
  const { backup, existingUrls, current, now, makeId } = options
  const dirExists = options.dirExists ?? ((dir: string) => fs.existsSync(dir))
  const fileExists = options.fileExists ?? ((file: string) => fs.existsSync(file))

  const seen = new Set(existingUrls)
  const jobs: Job[] = []
  let skipped = 0
  for (const raw of backup.jobs) {
    const url = typeof raw?.url === 'string' ? raw.url.trim() : ''
    if (!/^https?:\/\//i.test(url) || seen.has(url)) {
      skipped++
      continue
    }
    const job = importJob(raw, makeId(), now, fileExists)
    if (!job) {
      skipped++
      continue
    }
    seen.add(url)
    jobs.push(job)
  }

  const incoming: Partial<Settings> = { ...current, ...backup.settings, bridgeToken: current.bridgeToken }
  const dir = typeof backup.settings.downloadDir === 'string' ? backup.settings.downloadDir : ''
  if (!dir || !dirExists(dir)) incoming.downloadDir = current.downloadDir
  const settings = normalizeSettings(incoming as Settings)

  return { jobs, settings, skipped }
}
