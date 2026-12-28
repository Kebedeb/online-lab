import { describe, expect, it } from 'vitest'
import { credits } from './licenses-plugin.ts'

describe('credits and license texts', () => {
  const list = credits()

  it('lists what the site ships', () => {
    expect(list.map((c) => c.credit.id)).toEqual(['pyodide', 'python', 'numpy', 'react', 'katex', 'instrument-sans', 'ibm-plex-mono'])
  })

  it('has a license text for every entry, matching its license', () => {
    const files = new Set<string>()
    for (const { credit, read } of list) {
      const text = read().toString('utf8')
      expect(text.length, credit.name).toBeGreaterThan(500)
      expect(credit.version, credit.name).toMatch(/^\d+\.\d+/)
      expect(credit.source, credit.name).toMatch(/^https:\/\/github\.com\//)
      files.add(credit.file)
      const first = text.slice(0, 4000)
      if (/MIT/.test(credit.license)) expect(first, credit.name).toMatch(/MIT License|Permission is hereby granted/)
      if (/Open Font/.test(credit.license)) expect(first, credit.name).toMatch(/SIL Open Font License, Version 1\.1/)
      if (/Mozilla/.test(credit.license)) expect(first, credit.name).toMatch(/Mozilla Public License Version 2\.0/)
      if (/Python Software Foundation/.test(credit.license)) expect(text, credit.name).toMatch(/PYTHON SOFTWARE FOUNDATION LICENSE VERSION 2/)
      if (/BSD/.test(credit.license)) expect(first, credit.name).toMatch(/Redistribution and use in source and binary forms/)
    }
    expect(files.size).toBe(list.length)
  })
})
