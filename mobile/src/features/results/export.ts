import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getApiBaseUrl, API_PREFIX } from '../../lib/config';

/** The result of an export attempt. */
export interface ExportOutcome {
  /** Whether the file was handed to the share sheet. */
  shared: boolean;
  /** A message to show the user. */
  message: string;
  /** The location of the written file. */
  uri: string;
}

/**
 * Exports an evaluation and hands the file to the share sheet.
 *
 * The export is written to the cache directory before being shared.
 */
export async function exportEvaluation(
  evaluationId: string,
  format: 'csv' | 'json',
): Promise<ExportOutcome> {
  const response = await fetch(
    `${getApiBaseUrl()}${API_PREFIX}/evaluations/${evaluationId}/export?format=${format}`,
    {
      headers: {
        Accept: format === 'csv' ? 'text/csv' : 'application/json',
      },
    },
  );

  if (!response.ok) {
    throw new Error('The export could not be created. Please try again.');
  }

  const contents = await response.text();

  const file = new File(Paths.cache, `omr-result-${evaluationId}.${format}`);
  file.create({ overwrite: true, intermediates: true });
  await file.write(contents);

  const mimeType = format === 'csv' ? 'text/csv' : 'application/json';
  const uti = format === 'csv' ? 'public.comma-separated-values-text' : 'public.json';

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType,
      UTI: uti,
      dialogTitle: 'Export evaluation',
    });
    return { shared: true, message: 'The result was shared.', uri: file.uri };
  }

  return {
    shared: false,
    message: 'Sharing is not available on this device. The export was saved to the app files.',
    uri: file.uri,
  };
}
