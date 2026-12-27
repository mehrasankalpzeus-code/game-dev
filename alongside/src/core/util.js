// Small helpers with no networking, so the home page loads fast.
export function params() {
  const q = new URLSearchParams(location.search)
  return {
    code: (q.get('r') || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32),
    relay: q.get('relay'),
    demo: q.get('demo') === '1',
    name: q.get('name')
  }
}

export function randomCode() {
  const a = ['mango', 'neon', 'velvet', 'cosmic', 'lofi', 'amber', 'night', 'jade', 'cloud', 'ember', 'pixel', 'chai', 'saffron', 'monsoon']
  const b = ['loft', 'den', 'deck', 'nook', 'attic', 'studio', 'garden', 'harbor', 'roof', 'cabin']
  const pick = l => l[Math.floor(Math.random() * l.length)]
  return `${pick(a)}-${pick(b)}-${Math.floor(10 + Math.random() * 89)}`
}

