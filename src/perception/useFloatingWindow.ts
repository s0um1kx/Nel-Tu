import { useCallback, useEffect, useState } from 'react';

interface DocumentPictureInPictureApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
}

function getDocumentPip(): DocumentPictureInPictureApi | null {
  const w = window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi };
  return w.documentPictureInPicture ?? null;
}

function copyStyles(targetDoc: Document) {
  document.querySelectorAll('style, link[rel="stylesheet"]').forEach((node) => {
    targetDoc.head.appendChild(node.cloneNode(true));
  });
  targetDoc.documentElement.style.background = '#0d0a14';
  targetDoc.body.style.margin = '0';
  targetDoc.body.style.background = '#0d0a14';
  targetDoc.body.style.overflow = 'hidden';
}

export interface FloatingState {
  pipWindow: Window | null;
  container: HTMLElement | null;
  kind: 'off' | 'doc-pip' | 'popup';
  error: string | null;
  openFloat: () => Promise<void>;
  closeFloat: () => void;
}

export function useFloatingWindow(): FloatingState {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const [kind, setKind] = useState<'off' | 'doc-pip' | 'popup'>('off');
  const [error, setError] = useState<string | null>(null);

  const closeFloat = useCallback(() => {
    setPipWindow((prev) => {
      if (prev && !prev.closed) prev.close();
      return null;
    });
    setContainer(null);
    setKind('off');
  }, []);

  const openFloat = useCallback(async () => {
    setError(null);
    const docPip = getDocumentPip();
    try {
      let win: Window | null = null;
      let nextKind: 'doc-pip' | 'popup' = 'doc-pip';

      if (docPip) {
        win = await docPip.requestWindow({ width: 380, height: 420 });
      } else {
        nextKind = 'popup';
        win = window.open('', 'nel-tu-companion', 'popup,width=380,height=420');
      }

      if (!win) {
        setError('Floating window was blocked by the browser.');
        return;
      }

      win.document.title = 'Nel-Tu';
      copyStyles(win.document);
      const mount = win.document.createElement('div');
      mount.style.width = '100vw';
      mount.style.height = '100vh';
      win.document.body.innerHTML = '';
      win.document.body.appendChild(mount);

      const onClose = () => {
        setPipWindow(null);
        setContainer(null);
        setKind('off');
      };
      win.addEventListener('pagehide', onClose);
      win.addEventListener('beforeunload', onClose);

      setPipWindow(win);
      setContainer(mount);
      setKind(nextKind);
    } catch {
      setError('Could not open floating companion window.');
    }
  }, []);

  useEffect(() => closeFloat, [closeFloat]);

  return { pipWindow, container, kind, error, openFloat, closeFloat };
}
