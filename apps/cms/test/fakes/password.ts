// Written by Payload 3.90's own local strategy for HELD_PASSWORD, so a check against it is pinned
// to the format Payload stores.
const HELD_PASSWORD = 'wp1 member password ok 2026'

const STORED_PASSWORD = {
  salt: '23f27cf97c7396346f0b5765f60f2da67d480f925ff156dc6129fde73ade101e',
  hash: 'pbkdf2-sha256-v1:91ccc9c57db3fd28a8db89491ba5bf250713b73a3cc9933553a53a3322fa6f04',
}

// Written by the same Payload function for the composed (NFKC) form of a Romanian password, as
// apps/cms stores it after normalising what the member typed.
const ROMANIAN_PASSWORD = 'ședință la bancă din Brașov'

const STORED_ROMANIAN_PASSWORD = {
  salt: '5fcf211afa89bf05d526fe8c39d241031b128aa5452c81f9dbf7c8a4f32d1747',
  hash: 'pbkdf2-sha256-v1:8051ebe8ad276e0677600f2ef42995403dddea9e586549bed86279e1a9ea8e43',
}

export { HELD_PASSWORD, ROMANIAN_PASSWORD, STORED_PASSWORD, STORED_ROMANIAN_PASSWORD }
