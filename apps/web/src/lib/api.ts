/** Endereço da API, visível no navegador (NEXT_PUBLIC_*). */
export const API_URL = process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001/api/v1';

export async function getApiHealth(): Promise<'ok' | 'indisponível'> {
  try {
    const res = await fetch(`${API_URL}/health`, { cache: 'no-store' });
    return res.ok ? 'ok' : 'indisponível';
  } catch {
    return 'indisponível';
  }
}
