import { save } from '@tauri-apps/plugin-dialog';
import { writeTextFile } from '@tauri-apps/plugin-fs';

export interface SaveFileDialogFilter {
  name: string;
  extensions: string[];
}

export interface SaveFileDialogOptions {
  defaultPath: string;
  content: string;
  filters?: SaveFileDialogFilter[];
  contentType?: string;
}

/**
 * Prompts the user with a native Save As dialog (in Tauri) to choose the folder and file name,
 * falling back to a browser blob download when running outside Tauri.
 * Returns true if the file was saved, or false if the user cancelled the dialog.
 */
export async function saveFileWithDialog({
  defaultPath,
  content,
  filters,
  contentType = 'application/json'
}: SaveFileDialogOptions): Promise<boolean> {
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    const filePath = await save({
      defaultPath,
      filters
    });
    if (!filePath) {
      return false;
    }
    await writeTextFile(filePath, content);
    return true;
  }

  downloadAsFile(defaultPath, content, contentType);
  return true;
}

export function downloadAsFile(filename: string, content: string, contentType: string = 'application/json') {
  const blob = new Blob([content], { type: contentType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function openFileAndRead(accept: string = '.json'): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    
    input.onchange = (e: any) => {
      const file = e.target.files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }
      
      const reader = new FileReader();
      reader.onload = (event) => {
        resolve(event.target?.result as string);
      };
      reader.onerror = (error) => reject(error);
      reader.readAsText(file);
    };
    
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  });
}

export function openFilesAndRead(accept: string = '.json'): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.style.display = 'none';
    
    input.onchange = async (e: any) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) {
        reject(new Error('No file selected'));
        return;
      }
      
      const readPromises = files.map((file: any) => {
        return new Promise<string>((res, rej) => {
          const reader = new FileReader();
          reader.onload = (event) => res(event.target?.result as string);
          reader.onerror = (error) => rej(error);
          reader.readAsText(file);
        });
      });
      
      try {
        const contents = await Promise.all(readPromises);
        resolve(contents);
      } catch (err) {
        reject(err);
      }
    };
    
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  });
}

export function openFilesWithNames(accept: string = '.json,.yaml,.yml'): Promise<{name: string, content: string}[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = true;
    input.style.display = 'none';
    
    input.onchange = async (e: any) => {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) {
        reject(new Error('No file selected'));
        return;
      }
      
      const readPromises = files.map((file: any) => {
        return new Promise<{name: string, content: string}>((res, rej) => {
          const reader = new FileReader();
          reader.onload = (event) => res({ name: file.name, content: event.target?.result as string });
          reader.onerror = (error) => rej(error);
          reader.readAsText(file);
        });
      });
      
      try {
        const results = await Promise.all(readPromises);
        resolve(results);
      } catch (err) {
        reject(err);
      }
    };
    
    document.body.appendChild(input);
    input.click();
    document.body.removeChild(input);
  });
}
