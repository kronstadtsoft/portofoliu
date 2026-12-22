import * as SecureStore from 'expo-secure-store'
import * as v from 'valibot'

export async function readSecureJson<T>(
  key: string,
  schema: v.GenericSchema<unknown, T>,
): Promise<T | null> {
  try {
    const raw = await SecureStore.getItemAsync(key)
    if (raw === null || raw === '') {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    const checked = v.safeParse(schema, parsed)
    return checked.success ? checked.output : null
  } catch {
    return null
  }
}

export async function writeSecureJson(key: string, value: unknown): Promise<void> {
  try {
    await SecureStore.setItemAsync(key, JSON.stringify(value))
  } catch {
    // Secure storage write failure should not crash the UI.
  }
}

export async function deleteSecureKey(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key)
  } catch {
    // Ignore deletion errors for absent keys.
  }
}
