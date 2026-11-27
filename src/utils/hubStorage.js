// Firebase Storage access for the Revision Hub's photo note images —
// users/{uid}/photos/{itemId}/{imageId}*.jpg. Images are the one uploaded
// file type that DOES sync across devices (unlike the much larger PDFs in
// My Library, which stay local-only — see utils/myKitabDb.js), since
// they're small enough after client-side compression that pushing them
// through Storage on mobile data is reasonable.
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { storage } from "../lib/firebase.js";

function requireStorage() {
  if (!storage) throw new Error("Photo storage isn't available right now.");
}

function photoPath(uid, itemId, fileName) {
  return `users/${uid}/photos/${itemId}/${fileName}`;
}

export async function uploadPhotoBlob(uid, itemId, fileName, blob) {
  requireStorage();
  const storageRef = ref(storage, photoPath(uid, itemId, fileName));
  await uploadBytes(storageRef, blob, { contentType: blob.type || "image/jpeg" });
  return storageRef.fullPath;
}

export async function getPhotoUrl(storagePath) {
  requireStorage();
  return getDownloadURL(ref(storage, storagePath));
}

// Fetches the actual bytes back as a Blob — needed wherever an edit
// (rotate/crop/brightness) has to re-render FROM the untouched original,
// not just display it. Firebase Storage download URLs embed their own
// access token, so a plain fetch() works with no extra auth wiring.
export async function fetchPhotoBlob(storagePath) {
  const url = await getPhotoUrl(storagePath);
  const res = await fetch(url);
  if (!res.ok) throw new Error("This photo couldn't be loaded.");
  return res.blob();
}

export async function deletePhoto(storagePath) {
  if (!storage || !storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Already gone, or offline — nothing more useful to do; a lingering
    // orphaned file in Storage costs nothing functionally.
  }
}
