/**
 * Every Firestore function the app calls, and the only place that names the library besides
 * `firebase.ts` (a lint rule holds this). In training mode they are those of the made-up store, so
 * no screen can reach the real one.
 */
import * as real from 'firebase/firestore'
import * as local from '../training/localFirestore'
import { isTraining } from '../training/mode'

export type { DocumentData, Query, QuerySnapshot } from 'firebase/firestore'

/** The made-up one has only the shapes this app uses, so it is not the same type. */
const pick = <T>(theirs: T, made: unknown): T => (isTraining() ? (made as T) : theirs)

export const collection = pick(real.collection, local.collection)
export const doc = pick(real.doc, local.doc)
export const query = pick(real.query, local.query)
export const where = pick(real.where, local.where)

export const getDoc = pick(real.getDoc, local.getDoc)
export const getDocFromServer = pick(real.getDocFromServer, local.getDocFromServer)
export const getDocs = pick(real.getDocs, local.getDocs)
export const getDocsFromCache = pick(real.getDocsFromCache, local.getDocsFromCache)
export const getDocsFromServer = pick(real.getDocsFromServer, local.getDocsFromServer)
export const onSnapshot = pick(real.onSnapshot, local.onSnapshot)

export const setDoc = pick(real.setDoc, local.setDoc)
export const updateDoc = pick(real.updateDoc, local.updateDoc)
export const deleteDoc = pick(real.deleteDoc, local.deleteDoc)
export const writeBatch = pick(real.writeBatch, local.writeBatch)
export const runTransaction = pick(real.runTransaction, local.runTransaction)

export const arrayUnion = pick(real.arrayUnion, local.arrayUnion)
export const serverTimestamp = pick(real.serverTimestamp, local.serverTimestamp)
export const FieldPath = pick(real.FieldPath, local.FieldPath)
export type FieldPath = real.FieldPath
/** Only the workbook import and the restore ask by id, and training has neither. */
export const documentId = real.documentId
