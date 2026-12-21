'use client';

import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import vintagePhotos from './vintage-room-photos.webp';
import styles from './room-booking.module.css';

const photos = [
  { position: '0% 0%', description: 'Antique four-poster bed and garden windows' },
  { position: '100% 0%', description: 'Sage-green heritage room with a brass bed' },
  { position: '0% 100%', description: 'Mahogany bed and colonial-style furnishings' },
  { position: '100% 100%', description: 'Classic country inn room with floral bedding' },
];

export default function RoomPhoto({ name, index, available }: {
  name: string;
  index: number;
  available: boolean;
}) {
  const [current, setCurrent] = useState(index % photos.length);
  const photo = photos[current];

  return (
    <div className={`${styles.roomImage} ${styles.vintageRoomImage}`}>
      <div
        role="img"
        aria-label={`Illustrative bedroom for ${name}. ${photo.description}`}
        className={styles.vintageRoomPhoto}
        style={{ backgroundImage: `url("${vintagePhotos.src}")`, backgroundPosition: photo.position }}
      />
      <span className={styles.imageBadge} data-tone={available ? 'green' : undefined}>
        {available ? 'Available for dates' : 'Unavailable for dates'}
      </span>
      <span className={styles.imageDots} aria-hidden="true">
        {photos.map(({ position }, i) => <i key={position} data-active={current === i || undefined}/>)}
      </span>
      <div className={styles.carouselButtons}>
        <button type="button" aria-label={`Previous photo for ${name}`} onClick={() => setCurrent(value => (value + photos.length - 1) % photos.length)}>
          <ChevronLeft size={18}/>
        </button>
        <button type="button" aria-label={`Next photo for ${name}`} onClick={() => setCurrent(value => (value + 1) % photos.length)}>
          <ChevronRight size={18}/>
        </button>
      </div>
    </div>
  );
}
