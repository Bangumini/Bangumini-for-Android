import { Storage } from "nsh";

export async function getPreference(key: string): Promise<string | null> {
  try {
    return await Storage.getItem(key);
  } catch {
    return null;
  }
}

export async function setPreference(key: string, value: string): Promise<void> {
  await Storage.setItem(key, value);
}

export async function removePreference(key: string): Promise<void> {
  await Storage.removeItem(key);
}
