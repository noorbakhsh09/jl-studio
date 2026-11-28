import type { Project } from '../types'
import { makeMixer, makeTracks } from './defaults'

export const PROJECT_EXT = 'jlsp'

export function serializeProject(p: Project): string {
  return JSON.stringify({ ...p, app: 'jl-studio' })
}

/** Parse and validate/migrate a project file. Throws on invalid input. */
export function parseProject(text: string): Project {
  const raw = JSON.parse(text)
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.channels) || !Array.isArray(raw.patterns)) throw new Error('Not a JL Studio project')
  const p = raw as Project & { app?: string }
  delete p.app
  p.version ??= 1
  p.bpm = Math.min(999, Math.max(10, Number(p.bpm) || 120))
  p.swing ??= 0
  p.masterVolume ??= 0.8
  p.tracks ??= makeTracks()
  p.clips ??= []
  p.mixer ??= makeMixer()
  p.automations ??= []
  p.samples ??= []
  p.songLength ??= 0
  return p
}
