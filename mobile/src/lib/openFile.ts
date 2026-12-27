import { File } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { Platform } from 'react-native'

/**
 * Shows a file to the member. Android's share sheet can only send a file on, so there the app that
 * reads its type opens it. iOS keeps the sheet, which has a preview: its full-screen viewer lies
 * over the whole app, where neither the lock nor the app switcher's cover would hide the file.
 */
export async function openFile(file: File, mimeType: string, title: string): Promise<void> {
  if (Platform.OS === 'android' && (await File.canPreview(file, { mimeType }))) {
    await File.preview(file, { mimeType, title })
  } else if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title })
  }
}
