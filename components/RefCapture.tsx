'use client';

import { useEffect } from 'react';
import { cleanRef, rememberRef } from '@/lib/referral';

/** Mounted once in the layout: a referral link like /?ref=SAMSPOV on any page is remembered, so signup needs no typing. */
export default function RefCapture() {
  useEffect(() => {
    const ref = cleanRef(new URLSearchParams(window.location.search).get('ref'));
    if (ref) rememberRef(ref);
  }, []);
  return null;
}
