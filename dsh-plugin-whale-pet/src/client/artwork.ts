import manifest from '../../assets/original/manifest.json'

const originals: Record<string, { pixel: string; original: string }> = manifest

// Match the pack revision so newly forged or third-party packs keep their own artwork.
export function artworkUrl(id: string, url: string) {
  const entry = originals[id]
  const slash = url.lastIndexOf('/') + 1
  return entry && url.slice(slash) === entry.pixel
    ? url.slice(0, slash) + entry.original
    : url
}

// These two specific strips combine standing and lifted poses. Keep the frame
// choices tied to their content hashes so newly forged strips play as authored.
export function interactionClip(source: string) {
  switch (source.slice(source.lastIndexOf('/') + 1)) {
    case 'interact_pet-original-ca5cc7e5c0e9.png':
      return click
    case 'interact_drag-original-6df1bbb6f6a1.png':
      return grip
  }
}
// Scale the grounded pose to the idle strip's height around their shared foot baseline.
const click = { first: 0, count: 2, frames: [0, 1, 1, 0], hold: false, scale: 1.07, thumbnail: 1 }
const grip = { first: 2, count: 1, frames: [0], hold: true, scale: 1, thumbnail: 0 }

// The packaged strip keeps the original resolution and only the poses used in playback.
export function playbackUrl(source: string) {
  const name = source.slice(source.lastIndexOf('/') + 1)
  if (name === 'sleep-original-5cc170be861a.png' || name === 'search_web-original-04f4b85da27a.png')
    return source.replace(/\.png$/, '-playback.png')
  return interactionClip(source) ? source.replace(/\.png$/, '-poses.png') : source
}
