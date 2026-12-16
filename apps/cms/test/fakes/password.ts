// Written by Payload 3.90's own local strategy for HELD_PASSWORD, so a check against it is pinned
// to the format Payload stores.
const HELD_PASSWORD = 'wp1 member password ok 2026'

const STORED_PASSWORD = {
  salt: '23f27cf97c7396346f0b5765f60f2da67d480f925ff156dc6129fde73ade101e',
  hash: 'pbkdf2-sha256-v1:91ccc9c57db3fd28a8db89491ba5bf250713b73a3cc9933553a53a3322fa6f04',
}

export { HELD_PASSWORD, STORED_PASSWORD }
