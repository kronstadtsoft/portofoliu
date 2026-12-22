// Commands that carry the Android upload keystore password (scripts/mobile-release.ts).
// Secrets are passed strictly via environment variables or stdin, never as CLI arguments.

const KEY_ALIAS = 'upload'
const KEYCHAIN_SERVICE = 'portofoliu-mobile-upload-keystore'
const STORE_PASSWORD_ENV = 'PORTOFOLIU_UPLOAD_STORE_PASSWORD'

interface Step {
  command: string[]
  env?: Record<string, string>
  stdin?: string
}

function keystoreSteps(password: string, file: string): [Step, Step] {
  if (!/^[A-Za-z0-9]+$/.test(password)) {
    throw new Error('The password of the upload key must have letters and digits only.')
  }
  return [
    {
      command: ['security', '-i'],
      stdin: `add-generic-password -a upload -s ${KEYCHAIN_SERVICE} -w ${password} -U\n`,
    },
    {
      command: [
        'keytool',
        '-genkeypair',
        '-keystore',
        file,
        '-alias',
        KEY_ALIAS,
        '-keyalg',
        'RSA',
        '-keysize',
        '4096',
        '-validity',
        '9125',
        '-storepass:env',
        STORE_PASSWORD_ENV,
        '-keypass:env',
        STORE_PASSWORD_ENV,
        '-dname',
        'CN=Portofoliu upload key, O=KRONSTADT FAMILY INVEST S.R.L., L=Brasov, C=RO',
      ],
      env: { [STORE_PASSWORD_ENV]: password },
    },
  ]
}

function gradleSigning(key: { file: string; alias: string; password: string }): {
  arguments: string[]
  env: Record<string, string>
} {
  return {
    arguments: [
      `-PPORTOFOLIU_UPLOAD_STORE_FILE=${key.file}`,
      `-PPORTOFOLIU_UPLOAD_KEY_ALIAS=${key.alias}`,
    ],
    env: {
      ORG_GRADLE_PROJECT_PORTOFOLIU_UPLOAD_STORE_PASSWORD: key.password,
      ORG_GRADLE_PROJECT_PORTOFOLIU_UPLOAD_KEY_PASSWORD: key.password,
    },
  }
}

export { gradleSigning, KEY_ALIAS, KEYCHAIN_SERVICE, keystoreSteps, STORE_PASSWORD_ENV, type Step }
