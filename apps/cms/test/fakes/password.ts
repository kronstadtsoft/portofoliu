// Written by Payload 3.96's own local strategy with `auth.passwordHashIterations: 100000`
// for HELD_PASSWORD, so a check against it is pinned to the format Payload stores on Workers.
const HELD_PASSWORD = 'wp1 member password ok 2026'

const STORED_PASSWORD = {
  salt: 'dc0d022412f5a650371752d6ee8c413e3facbd34a6443877d051c912dec1d5c2',
  hash: 'pbkdf2-sha256-100k-v1:2a3341ef843cb628a7043a6eb95e2d28ec33b9a13a953177daaca67f316c2755',
}

// Written by the same Payload function for the composed (NFKC) form of a Romanian password, as
// apps/cms stores it after normalising what the member typed.
const ROMANIAN_PASSWORD = 'ședință la bancă din Brașov'

const STORED_ROMANIAN_PASSWORD = {
  salt: '4df6e9956b43589428074434c6f00f83550d60e894ece940ea71fde162899085',
  hash: 'pbkdf2-sha256-100k-v1:4918a86d0fff5890cea0436e14226052ce46fa4d25e2cce3e31adb7c536925a3',
}

export { HELD_PASSWORD, ROMANIAN_PASSWORD, STORED_PASSWORD, STORED_ROMANIAN_PASSWORD }
