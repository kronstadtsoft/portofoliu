import { describe, expect, test } from 'bun:test'
import { isLocalHost, normalizeOrigin } from './config'

describe('origin validation and HTTPS enforcement', () => {
  test('upgrades bare domain to https and strips trailing slashes', () => {
    expect(normalizeOrigin('portofoliu.app/', false)).toBe('https://portofoliu.app')
    expect(normalizeOrigin('https://portofoliu.app///', false)).toBe('https://portofoliu.app')
  })

  test('refuses plain HTTP in release mode even for localhost', () => {
    expect(() => normalizeOrigin('http://localhost:5173', false)).toThrow(/HTTPS/i)
    expect(() => normalizeOrigin('http://portofoliu.app', false)).toThrow(/HTTPS/i)
  })

  test('allows plain HTTP only for local hosts in development mode', () => {
    expect(normalizeOrigin('http://localhost:5173', true)).toBe('http://localhost:5173')
    expect(normalizeOrigin('http://127.0.0.1:5173', true)).toBe('http://127.0.0.1:5173')
    expect(normalizeOrigin('http://10.0.2.2:5173', true)).toBe('http://10.0.2.2:5173')
    expect(normalizeOrigin('http://192.168.1.50:5173', true)).toBe('http://192.168.1.50:5173')
    expect(() => normalizeOrigin('http://portofoliu.app', true)).toThrow(/HTTPS/i)
  })

  test('recognises local hostnames accurately', () => {
    expect(isLocalHost('localhost')).toBe(true)
    expect(isLocalHost('demo.localhost')).toBe(true)
    expect(isLocalHost('portofoliu.app')).toBe(false)
  })
})
