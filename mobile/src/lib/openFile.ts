import { File } from 'expo-file-system'
import * as Sharing from 'expo-sharing'

/**
 * Shows a file to the member in the phone's own viewer. Android's share sheet can only send a file
 * on, so it is left for a type that nothing on the phone can show.
 */
export async function openFile(file: File, mimeType: string, title: string): Promise<void> {
  if (await File.canPreview(file, { mimeType })) {
    await File.preview(file, { mimeType, title })
  } else if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: title })
  }
}
