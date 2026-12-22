import { useEffect, useRef } from 'react';
import { Icon } from './Icon';
import styles from './ImageViewer.module.css';

/** Full-size view of an attached image (Chrome blocks opening data: URLs in a tab). */
export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog ref={ref} className={styles.viewer} aria-label="Attached image" onClose={onClose} onClick={() => ref.current?.close()}>
      <img src={src} alt="Attached image, full size" />
      <button type="button" className={styles.close} aria-label="Close image">
        <Icon name="close" size={18} />
      </button>
    </dialog>
  );
}
