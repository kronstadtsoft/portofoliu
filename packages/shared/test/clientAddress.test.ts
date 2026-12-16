import { describe, expect, it } from 'vitest'
import { clientBucket, clientBucketOf } from '../src/clientAddress'

describe('the client a per-address rate limit counts', () => {
  it('counts an IPv4 client by its address', () => {
    expect(clientBucket('203.0.113.7')).toBe('203.0.113.7')
    expect(clientBucket(' 203.0.113.007 ')).toBe('203.0.113.7')
  })

  it('counts every address of one IPv6 /64 as one client', () => {
    const one = clientBucket('2001:db8:1:2:aaaa:bbbb:cccc:dddd')

    expect(one).toBe('2001:db8:1:2::/64')
    expect(clientBucket('2001:db8:1:2::1')).toBe(one)
    expect(clientBucket('2001:0DB8:0001:0002:ffff:0:0:9')).toBe(one)
    expect(clientBucket('2001:db8:1:2:3:4:5:6%eth0')).toBe(one)
    expect(clientBucket('2001:db8:1:3::1')).not.toBe(one)
  })

  it('expands :: wherever it stands', () => {
    expect(clientBucket('::1')).toBe('0:0:0:0::/64')
    expect(clientBucket('2001:db8::')).toBe('2001:db8:0:0::/64')
    expect(clientBucket('2001::7:8:9')).toBe('2001:0:0:0::/64')
    expect(clientBucket('::2001:db8:1:2:3:4:5')).toBe('0:2001:db8:1::/64')
  })

  it('counts an IPv4-mapped IPv6 address as the IPv4 it carries', () => {
    expect(clientBucket('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(clientBucket('::FFFF:cb00:7107')).toBe('203.0.113.7')
    expect(clientBucket('0:0:0:0:0:ffff:203.0.113.7')).toBe('203.0.113.7')
  })

  it('puts every address that does not parse in one shared bucket, never an unlimited one', () => {
    const garbage = [
      'not an address',
      '203.0.113',
      '203.0.113.256',
      '1:2:3:4:5:6:7:8:9',
      '1::2::3',
      '1:2:3:4:5:6:7:8::',
      '12345::1',
      '::ffff:203.0.113.999',
      '1.2.3.4::1',
      ':',
    ]

    for (const address of garbage) {
      expect(clientBucket(address), address).toBe('unparsed')
    }
  })

  it('has no client when no address was sent', () => {
    expect(clientBucket(null)).toBeNull()
    expect(clientBucket(undefined)).toBeNull()
    expect(clientBucket('  ')).toBeNull()
    expect(clientBucketOf(new Headers())).toBeNull()
    expect(clientBucketOf(new Headers({ 'CF-Connecting-IP': '2001:db8::5' }))).toBe(
      '2001:db8:0:0::/64',
    )
  })
})
