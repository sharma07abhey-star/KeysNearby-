/**
 * src/context/DemoContext.jsx
 *
 * Shared app data: auth, vehicles, bookings, messages, rides.
 * Redux Toolkit (src/store) handles interaction state (toasts, chat, feedback).
 * Page-only state (filters, form fields) stays local with useState.
 *
 * Security: passwords are NEVER stored in React state. The `user` object
 * only contains { id, name, email, phone, location, verification }.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import cretaImg from "../assets/car_hyundai_creta.jpg";
import cityImg from "../assets/car_honda_city.jpg";
import nexonImg from "../assets/car_tata_nexon.jpg";
import swiftImg from "../assets/car_maruti_swift.jpg";
import {
  createBooking,
  createConversation,
  createFavorite,
  createHostRequest,
  createPayment,
  createRide,
  createRideBooking,
  createRideMessage,
  deleteBooking,
  deleteFavorite,
  deleteVehicle,
  getBookings,
  getConversations,
  getEarningsHistory,
  getFavorites,
  getHostRequests,
  getRide,
  getRideBookings,
  getRides,
  getUserById,
  getVehicles,
  updateBooking,
  updateConversation,
  updateHostRequest,
  updateRide,
  updateRideBooking,
  updateUser,
  updateVehicle as patchVehicle,
  createVehicle as postVehicle,
} from "../services/api";
import { DEFAULT_ORIGIN, getBrowserLocation, haversineKm, lookupPlace, resolvePlace, reverseGeocode, roundKm } from "../services/geo";
import { pushToast } from "../store/uiSlice";
import { initials } from "../utils/format";
import { hasOverlap } from "../utils/dates";
import { DemoContext } from "./demoStore";

export { DemoContext } from "./demoStore";

// ── Image map ─────────────────────────────────────────────────────────────────
// Filename strings stored in db.json → Vite-imported asset URLs.
// Vehicles without a recognised filename get null (VehicleArt silhouette).
const IMAGE_MAP = {
  "car_hyundai_creta.jpg": cretaImg,
  "car_honda_city.jpg": cityImg,
  "car_tata_nexon.jpg": nexonImg,
  "car_maruti_swift.jpg": swiftImg,
};

function resolveImage(value) {
  if (!value) return null;
  // Already a blob/data URL (freshly uploaded photo) — pass through
  if (/^(blob:|data:|https?:\/\/)/.test(value)) return value;
  return IMAGE_MAP[value] ?? null;
}

// ── Session ───────────────────────────────────────────────────────────────────
// Only the user id is stored in localStorage.
function readStoredUserId() {
  return localStorage.getItem("knUserId") || null;
}

// Strip the password field before putting a user into state
function sanitize(u) {
  if (!u) return null;
  // eslint-disable-next-line no-unused-vars
  const { password: _pw, ...safe } = u;
  return safe;
}

// ── Canvas photo downscaler ───────────────────────────────────────────────────
// Requirement 12: downscale listing photos to max 800px JPEG (quality 0.7)
async function downscalePhoto(file) {
  return new Promise((resolve, reject) => {
    const MAX = 800;
    const img = new Image();
    const blobUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(blobUrl);
      let { width, height } = img;
      if (width > MAX || height > MAX) {
        const ratio = Math.min(MAX / width, MAX / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl);
      reject(new Error(`Could not read photo: ${file.name}`));
    };
    img.src = blobUrl;
  });
}

// ── Where "near me" is measured from ─────────────────────────────────────────
function readStoredOrigin() {
  try {
    const o = JSON.parse(localStorage.getItem("knOrigin") || "null");
    return o && Number.isFinite(o.lat) && Number.isFinite(o.lng) ? o : null;
  } catch {
    return null;
  }
}

const withMine = (list, uid) => list.map((r) => ({ ...r, mine: String(r.driverId) === String(uid) }));
const ACTIVE = ["Pending", "Confirmed"];

// ── Provider ─────────────────────────────────────────────────────────────────
export function DemoProvider({ children }) {
  const dispatch = useDispatch();

  // Convenience: dispatch a toast without needing { toast } passed around
  const toast = useCallback(
    (options) => dispatch(pushToast(options)),
    [dispatch],
  );

  // ── Auth state ─────────────────────────────────────────────────────────────
  const [user, setUser] = useState(null);       // never contains password
  const [userId, setUserId] = useState(null);
  const [authReady, setAuthReady] = useState(false); // true once session restored

  const [mode, setModeState] = useState(
    () => localStorage.getItem("knMode") || "renter",
  );
  const [verification, setVerification] = useState({
    email: true, phone: false, identity: false, licence: false,
  });

  // ── Data state ─────────────────────────────────────────────────────────────
  const [vehicles, setVehicles] = useState([]);
  const [status, setStatus] = useState("loading");
  const [loadError, setLoadError] = useState("");

  const [bookings, setBookings] = useState([]);
  const [hostRequests, setHostRequests] = useState([]);
  const [favorites, setFavorites] = useState([]);     // vehicleId strings
  const [favRecords, setFavRecords] = useState([]);   // full DB records
  const [conversations, setConversations] = useState([]);
  const [rides, setRides] = useState([]);
  const [rideBookings, setRideBookings] = useState([]);       // seats I asked for (I'm the passenger)
  const [driverRequests, setDriverRequests] = useState([]);   // seat requests on rides I drive
  const [origin, setOriginState] = useState(readStoredOrigin);
  const [earningsHistory, setEarningsHistory] = useState([3200, 4100, 5200, 4800, 6400]);

  // Keep a stable ref to userId for callbacks
  const userIdRef = useRef(userId);
  useEffect(() => { userIdRef.current = userId; }, [userId]);

  // Keep a stable ref to conversations so appendMessage can read latest without stale closure
  const conversationsRef = useRef([]);
  useEffect(() => { conversationsRef.current = conversations; }, [conversations]);

  // ── "Near me": GPS if the person allowed it, else their profile area, else Ludhiana ──
  const profileOrigin = useMemo(() => {
    const p = user?.location ? lookupPlace(user.location) : null;
    return p ? { lat: p.lat, lng: p.lng, label: user.location, source: "profile" } : null;
  }, [user?.location]);
  const effectiveOrigin = origin ?? profileOrigin ?? DEFAULT_ORIGIN;

  const setOrigin = useCallback((o) => {
    setOriginState(o);
    try {
      if (o) localStorage.setItem("knOrigin", JSON.stringify(o));
      else localStorage.removeItem("knOrigin");
    } catch {
      /* private mode: the choice just won't persist */
    }
  }, []);

  // Throws a friendly Error when GPS is blocked/unavailable; callers show it.
  const locateMe = useCallback(async () => {
    const pos = await getBrowserLocation();
    const label = (await reverseGeocode(pos)) || "Your location";
    const o = { lat: pos.lat, lng: pos.lng, label, source: "gps" };
    setOrigin(o);
    return o;
  }, [setOrigin]);

  // Distances are always measured live from the current origin.
  const vehiclesNear = useMemo(
    () =>
      vehicles.map((v) =>
        Number.isFinite(v.lat) && Number.isFinite(v.lng)
          ? { ...v, distance: roundKm(haversineKm(effectiveOrigin, v)) }
          : v,
      ),
    [vehicles, effectiveOrigin],
  );

  // ── Quiet background refresh: approvals, requests and payments show up without a reload ──
  const refreshQuiet = useCallback(async () => {
    const uid = userIdRef.current;
    if (!uid) return;
    try {
      const [r, mine, asDriver, bk, hr] = await Promise.all([
        getRides(),
        getRideBookings({ userId: uid }),
        getRideBookings({ driverId: uid }),
        getBookings({ userId: uid }),
        getHostRequests({ ownerId: uid }),
      ]);
      setRides(withMine(r.data, uid));
      setRideBookings(mine.data);
      setDriverRequests(asDriver.data);
      setBookings(bk.data);
      setHostRequests(hr.data);
    } catch {
      /* a failed poll is fine; the next one retries */
    }
  }, []);

  useEffect(() => {
    if (!userId) return undefined;
    const tick = () => {
      if (!document.hidden) refreshQuiet();
    };
    const timer = setInterval(tick, 8000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [userId, refreshQuiet]);

  // ── Session restore on mount ───────────────────────────────────────────────
  // Requirement 1: fetch user from API if knUserId is in localStorage.
  useEffect(() => {
    const stored = readStoredUserId();
    if (!stored) {
      setAuthReady(true);
      // Still load public data (vehicles, rides) even when not signed in
      loadPublicData();
      return;
    }
    getUserById(stored)
      .then((dbUser) => {
        const safe = sanitize(dbUser);
        setUser(safe);
        setUserId(safe.id);
        userIdRef.current = safe.id;
        // Restore verification from the user record
        if (dbUser.verification) setVerification(dbUser.verification);
        setAuthReady(true);
        loadAll(safe.id);
      })
      .catch((err) => {
        if (err?.response?.status === 404) {
          // User truly doesn't exist in the DB — clear the stale id
          localStorage.removeItem("knUserId");
          setAuthReady(true);
          loadPublicData();
        } else {
          // Network error — keep the id so the user can retry; show error state
          setStatus("error");
          setLoadError(err?.message || "Couldn't reach the server");
          setAuthReady(true);
        }
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Public data (no auth needed) ──────────────────────────────────────────
  async function loadPublicData() {
    setStatus("loading");
    setLoadError("");
    try {
      const [vRes, rRes] = await Promise.all([getVehicles(), getRides()]);
      setVehicles(
        vRes.data.map((v) => ({
          ...v,
          image: resolveImage(v.image),
          mine: false, // no logged-in user
        })),
      );
      setRides(rRes.data);
      setStatus("ready");
    } catch (err) {
      setLoadError(err.message);
      setStatus("error");
    }
  }

  // ── Full data load (signed-in user) ───────────────────────────────────────
  // Requirement 9: only fetch user-scoped data when signed in.
  const loadAll = useCallback(async (uid) => {
    // Guard: AsyncState may pass a click Event as onRetry argument — ignore non-strings
    const currentUid = typeof uid === "string" ? uid : userIdRef.current;
    setStatus("loading");
    setLoadError("");
    try {
      // Always fetch vehicles + rides (public)
      const [vRes, rRes] = await Promise.all([getVehicles(), getRides()]);

      const fetchedVehicles = vRes.data;
      const fetchedRides = rRes.data;

      let fetchedBookings = [];
      let fetchedRequests = [];
      let fetchedConvos = [];
      let fetchedRideBookings = [];
      let fetchedDriverReqs = [];
      let fetchedFavs = [];
      let fetchedEarnings = [3200, 4100, 5200, 4800, 6400];

      if (currentUid) {
        [
          { data: fetchedBookings },
          { data: fetchedRequests },
          { data: fetchedConvos },
          { data: fetchedRideBookings },
          { data: fetchedDriverReqs },
          { data: fetchedFavs },
          fetchedEarnings,
        ] = await Promise.all([
          getBookings({ userId: currentUid }),
          getHostRequests({ ownerId: currentUid }),
          getConversations({ userId: currentUid }),
          getRideBookings({ userId: currentUid }),
          getRideBookings({ driverId: currentUid }),
          getFavorites({ userId: currentUid }),
          getEarningsHistory(currentUid),
        ]);
      }

      // Requirement 2: compute mine = (ownerId === currentUid)
      setVehicles(
        fetchedVehicles.map((v) => ({
          ...v,
          image: resolveImage(v.image),
          mine: String(v.ownerId) === String(currentUid),
        })),
      );
      setRides(withMine(fetchedRides, currentUid));
      setDriverRequests(fetchedDriverReqs);
      setBookings(fetchedBookings);
      setHostRequests(fetchedRequests);
      setConversations(fetchedConvos);
      setRideBookings(fetchedRideBookings);
      setFavRecords(fetchedFavs);
      setFavorites(fetchedFavs.map((f) => f.vehicleId));
      setEarningsHistory(fetchedEarnings);
      setStatus("ready");
    } catch (err) {
      setLoadError(err.message);
      setStatus("error");
    }
  }, []);

  // Expose as loadVehicles for backward compat with FindVehicle/AsyncState
  const loadVehicles = loadAll;

  // ── Auth ──────────────────────────────────────────────────────────────────
  // signIn receives a safe (no password) user object from Login.jsx
  function signIn(safeUser) {
    localStorage.setItem("knUserId", safeUser.id);
    setUserId(safeUser.id);
    userIdRef.current = safeUser.id;
    setUser(sanitize(safeUser));
    if (safeUser.verification) setVerification(safeUser.verification);
    loadAll(safeUser.id);
  }

  // Requirement 9: signOut resets everything including verification and mode
  function signOut() {
    localStorage.removeItem("knUserId");
    localStorage.removeItem("knMode");
    setUserId(null);
    userIdRef.current = null;
    setUser(null);
    setMode("renter");
    setVerification({ email: true, phone: false, identity: false, licence: false });
    setBookings([]);
    setHostRequests([]);
    setConversations([]);
    setRideBookings([]);
    setDriverRequests([]);
    setFavRecords([]);
    setFavorites([]);
    // Reload public data
    loadPublicData();
  }

  // Requirement 9: strip password before saving to state
  async function updateProfile(patch) {
    if (!userId) return;
    try {
      const updated = await updateUser(userId, patch);
      setUser(sanitize(updated));
    } catch (err) {
      toast({ type: "error", title: "Couldn't save profile", message: err.message });
    }
  }

  // Requirement 10: persist verification on the user record
  async function verify(key) {
    const next = { ...verification, [key]: true };
    setVerification(next);
    if (userId) {
      updateUser(userId, { verification: next }).catch(() => {});
    }
  }

  function setMode(next) {
    localStorage.setItem("knMode", next);
    setModeState(next);
  }

  // ── Vehicles / favourites ─────────────────────────────────────────────────
  // Requirement 11: toast dispatched internally, no { toast } param needed
  async function toggleFavorite(vehicleId) {
    const existing = favRecords.find((f) => f.vehicleId === vehicleId);
    if (existing) {
      setFavRecords((r) => r.filter((f) => f.id !== existing.id));
      setFavorites((f) => f.filter((id) => id !== vehicleId));
      try {
        await deleteFavorite(existing.id);
      } catch (err) {
        setFavRecords((r) => [...r, existing]);
        setFavorites((f) => [...f, vehicleId]);
        toast({ type: "error", title: "Couldn't unsave", message: err.message });
      }
    } else {
      // Requirement 3: client-generated id
      const tempId = `fav-${crypto.randomUUID()}`;
      const record = { id: tempId, userId, vehicleId };
      setFavRecords((r) => [...r, record]);
      setFavorites((f) => [...f, vehicleId]);
      try {
        const created = await createFavorite({ userId, vehicleId });
        setFavRecords((r) => r.map((f) => (f.id === tempId ? created : f)));
      } catch (err) {
        setFavRecords((r) => r.filter((f) => f.id !== tempId));
        setFavorites((f) => f.filter((id) => id !== vehicleId));
        toast({ type: "error", title: "Couldn't save", message: err.message });
      }
    }
  }

  // Requirement 12: accept a File object and downscale it before storing
  async function processPhoto(file) {
    if (!file) return null;
    if (typeof file === "string") return file; // already a URL
    try {
      return await downscalePhoto(file);
    } catch (err) {
      toast({ type: "error", title: "Photo upload failed", message: err.message });
      return null;
    }
  }

  // Requirement 2: no "mine" flag stored in DB; ownerId drives it
  async function addVehicle(vehicle) {
    const imageData = vehicle._photoFile
      ? await processPhoto(vehicle._photoFile)
      : vehicle.image || null;

    const id = `veh-${crypto.randomUUID()}`;
    const ownerDisplayName = user?.name || "You";

    // Put the vehicle on the real map: look up the address, else a spot near the owner.
    let spot = null;
    try {
      spot = await resolvePlace(vehicle.location);
    } catch {
      /* geocoder unreachable: fall back below */
    }
    if (!spot) {
      spot = {
        lat: effectiveOrigin.lat + (Math.random() - 0.5) * 0.01,
        lng: effectiveOrigin.lng + (Math.random() - 0.5) * 0.01,
      };
    }
    const payload = {
      id,
      ...vehicle,
      _photoFile: undefined, // don't send File object to API
      name: `${vehicle.brand} ${vehicle.model}`.trim(),
      rating: 0,
      trips: 0,
      lat: spot.lat,
      lng: spot.lng,
      color: "blue",
      image: imageData,
      owner: ownerDisplayName,     // used by FindVehicle search haystack
      ownerName: ownerDisplayName, // used by RentVehicle / ensureConversation
      ownerId: userId,
      available: true,
    };
    try {
      const created = await postVehicle(payload);
      setVehicles((current) => [
        { ...created, image: resolveImage(created.image), mine: true },
        ...current,
      ]);
      return created;
    } catch (err) {
      toast({ type: "error", title: "Couldn't list vehicle", message: err.message });
      return null;
    }
  }

  async function updateVehicleAction(vehicleId, patch) {
    setVehicles((current) =>
      current.map((v) => (v.id === vehicleId ? { ...v, ...patch } : v)),
    );
    try {
      await patchVehicle(vehicleId, patch);
    } catch (err) {
      // Rollback
      const { data: fresh } = await getVehicles().catch(() => ({ data: null }));
      if (fresh) {
        setVehicles(
          fresh.map((v) => ({
            ...v,
            image: resolveImage(v.image),
            mine: String(v.ownerId) === String(userId),
          })),
        );
      }
      toast({ type: "error", title: "Couldn't update vehicle", message: err.message });
    }
  }

  async function removeVehicle(vehicleId) {
    setVehicles((current) => current.filter((v) => v.id !== vehicleId));
    try {
      await deleteVehicle(vehicleId);
    } catch (err) {
      const { data: fresh } = await getVehicles().catch(() => ({ data: null }));
      if (fresh) {
        setVehicles(
          fresh.map((v) => ({
            ...v,
            image: resolveImage(v.image),
            mine: String(v.ownerId) === String(userId),
          })),
        );
      }
      toast({ type: "error", title: "Couldn't remove vehicle", message: err.message });
    }
  }

  // ── Bookings (renter side) ────────────────────────────────────────────────
  // Requirements 5 + 6: double-booking check, Pending status, linked hostRequest
  async function addBooking(booking) {
    // Guard: vehicle must have an ownerId to receive host requests
    const vehicle = vehicles.find((v) => String(v.id) === String(booking.vehicleId));
    if (!vehicle?.ownerId) {
      toast({ type: "error", title: "Can't book this vehicle", message: "This vehicle can't take bookings yet." });
      return null;
    }

    // Check for overlapping bookings
    try {
      const { data: existing } = await getBookings({ vehicleId: booking.vehicleId });
      if (hasOverlap(existing, booking.start, booking.end)) {
        toast({ type: "error", title: "Not available for those dates.", message: "Choose different dates." });
        return null;
      }
    } catch (err) {
      toast({ type: "error", title: "Couldn't verify availability", message: err.message });
      return null;
    }

    // Requirement 3: client-generated id; new booking starts as Pending
    const id = `bk-${crypto.randomUUID()}`;
    const payload = { ...booking, id, status: "Pending", userId };

    let created;
    try {
      created = await createBooking(payload);
      setBookings((current) => [created, ...current]);
    } catch (err) {
      toast({ type: "error", title: "Couldn't confirm booking", message: err.message });
      return null;
    }

    // Create a linked host request. If it fails, roll back the booking.
    const reqId = `req-${crypto.randomUUID()}`;
    // Payout = Math.round(base * (1 - SERVICE_FEE_RATE))
    const hostPayout = Math.round(vehicle.price * booking.days * (1 - 0.05));
    const reqPayload = {
      id: reqId,
      vehicleId: booking.vehicleId,
      vehicle: booking.vehicle,
      renter: user?.name || "Renter",
      renterId: userId,
      bookingId: created.id,
      start: booking.start,
      end: booking.end,
      days: booking.days,
      payout: hostPayout,
      status: "Pending",
      ownerId: vehicle.ownerId,
    };
    try {
      const req = await createHostRequest(reqPayload);
      setHostRequests((current) => [req, ...current]);
    } catch (err) {
      // Roll back the booking so the DB stays consistent
      await deleteBooking(created.id).catch(() => {});
      setBookings((current) => current.filter((b) => b.id !== created.id));
      toast({ type: "error", title: "Booking cancelled", message: "Couldn't notify the owner. Please try again." });
      return null;
    }

    return created;
  }

  // cancelBooking: updates booking status, then looks up the linked host request
  // on the SERVER (not from local state) and patches it to Cancelled.
  async function cancelBooking(bookingId) {
    setBookings((current) =>
      current.map((b) => (b.id === bookingId ? { ...b, status: "Cancelled" } : b)),
    );
    try {
      await updateBooking(bookingId, { status: "Cancelled" });

      // Look up the linked host request directly from the server
      const { data: serverReqs } = await getHostRequests({ bookingId }).catch(() => ({ data: [] }));
      const linkedReq = serverReqs[0];
      if (linkedReq) {
        try {
          await updateHostRequest(linkedReq.id, { status: "Cancelled" });
          setHostRequests((current) =>
            current.map((r) => (r.id === linkedReq.id ? { ...r, status: "Cancelled" } : r)),
          );
        } catch (err) {
          toast({ type: "error", title: "Host request not updated", message: err.message });
        }
      }
    } catch (err) {
      // Rollback the optimistic update
      const { data: fresh } = await getBookings({ userId }).catch(() => ({ data: null }));
      if (fresh) setBookings(fresh);
      toast({ type: "error", title: "Couldn't cancel booking", message: err.message });
    }
  }

  // ── Host requests ─────────────────────────────────────────────────────────
  // Requirement 5: accept/decline updates BOTH the request AND the booking
  async function respondToRequest(requestId, accept) {
    const newStatus = accept ? "Accepted" : "Declined";
    const bookingStatus = accept ? "Confirmed" : "Declined";

    setHostRequests((current) =>
      current.map((r) => (r.id === requestId ? { ...r, status: newStatus } : r)),
    );

    try {
      const updatedReq = await updateHostRequest(requestId, { status: newStatus });

      // Update the linked booking
      if (updatedReq.bookingId) {
        await updateBooking(updatedReq.bookingId, { status: bookingStatus });
        // Update local booking state
        setBookings((current) =>
          current.map((b) =>
            b.id === updatedReq.bookingId ? { ...b, status: bookingStatus } : b,
          ),
        );
      }
    } catch (err) {
      const { data: fresh } = await getHostRequests({ ownerId: userId }).catch(() => ({ data: null }));
      if (fresh) setHostRequests(fresh);
      toast({ type: "error", title: "Couldn't respond to request", message: err.message });
    }
  }

  // ── Messages ──────────────────────────────────────────────────────────────
  // Messages: use conversationsRef so we read latest state without stale closure.
  // No side effects inside setState updaters.
  function sendMessage(conversationId, text) {
    appendMessage(conversationId, { from: "me", text, time: "Now" }, true);
  }

  function receiveMessage(conversationId, text) {
    appendMessage(conversationId, { from: "them", text, time: "Now" }, false);
  }

  function appendMessage(conversationId, message, clearUnread) {
    const current = conversationsRef.current;
    const convo = current.find((c) => c.id === conversationId);
    if (!convo) return;

    const newMessages = [...convo.messages, message];
    const newUnread = clearUnread ? 0 : convo.unread;
    const updated = current.map((c) =>
      c.id === conversationId ? { ...c, messages: newMessages, unread: newUnread } : c,
    );

    // Sync state and API in the correct order: state first, then API
    setConversations(updated);
    updateConversation(conversationId, { messages: newMessages, unread: newUnread }).catch((err) => {
      toast({ type: "error", title: "Message not saved", message: err.message });
    });
  }

  // ensureConversation: guard against missing ownerName (vehicle listed without owner)
  async function ensureConversation(ownerName, vehicleName) {
    if (!ownerName) {
      toast({ type: "error", title: "Can't start chat", message: "Owner name is missing for this vehicle." });
      return null;
    }

    const existing = conversations.find((c) => c.name === ownerName && c.userId === userId);
    if (existing) return existing.id;

    // id includes userId so two users chatting with the same owner never collide
    const id = `chat-${userId}-${ownerName.toLowerCase().replace(/\s+/g, "-")}`;
    const payload = {
      id,
      name: ownerName,
      initials: initials(ownerName),
      vehicle: vehicleName,
      unread: 0,
      userId,
      messages: [],
    };
    setConversations((current) => [payload, ...current]);
    try {
      await createConversation(payload);
    } catch (err) {
      toast({ type: "error", title: "Couldn't start conversation", message: err.message });
    }
    return id;
  }

  function markRead(conversationId) {
    setConversations((current) =>
      current.map((c) => (c.id === conversationId ? { ...c, unread: 0 } : c)),
    );
    updateConversation(conversationId, { unread: 0 }).catch(() => {});
  }

  // ── Ride pooling ──────────────────────────────────────────────────────────
  // How a shared ride works here:
  //   1. Driver publishes a ride (seats, price).
  //   2. A passenger REQUESTS seats -> booking status "Pending". Seats are NOT taken yet.
  //   3. The driver APPROVES (status "Confirmed", seats are deducted) or DECLINES.
  //   4. Once approved: phone numbers + group chat unlock for everyone on the ride,
  //      and the passenger can pay (UPI / card / netbanking) or choose cash.
  // json-server rule: never store null in a field ending in "Id" - leave it out instead.

  const rideSystemMessage = useCallback((rideId, text) => {
    createRideMessage({
      id: `msg-${crypto.randomUUID()}`,
      rideId,
      system: true,
      text,
      createdAt: new Date().toISOString(),
    }).catch(() => {});
  }, []);

  async function addRide(ride) {
    if (!user?.phone) {
      toast({ type: "error", title: "Add your mobile number first", message: "Passengers need a way to reach you. Add it in Profile." });
      return null;
    }
    const id = `ride-${crypto.randomUUID()}`;
    const payload = {
      ...ride,
      id,
      rating: 5,
      trips: 0,
      verified: verification.identity,
      driverName: user.name,
      driverId: userId,
      driverPhone: user.phone,
      seatsTotal: ride.seats,
    };
    try {
      const created = await createRide(payload);
      setRides((current) => [{ ...created, mine: true }, ...current]);
      rideSystemMessage(id, `${user.name} created this ride group. Passengers appear here once you approve them.`);
      return created;
    } catch (err) {
      toast({ type: "error", title: "Couldn't publish ride", message: err.message });
      return null;
    }
  }

  // Passenger asks for seats. Returns the pending booking, or null.
  async function requestRide(rideId, seatCount = 1, note = "") {
    if (!userId) return null;
    if (!user?.phone) {
      toast({ type: "error", title: "Add your mobile number first", message: "The driver and co-riders need to reach you once approved. Add it in Profile." });
      return null;
    }

    let freshRide;
    try {
      freshRide = await getRide(rideId);
    } catch (err) {
      toast({ type: "error", title: "Couldn't load ride", message: err.message });
      return null;
    }
    if (freshRide.driverId && String(freshRide.driverId) === String(userId)) {
      toast({ type: "error", title: "That's your own ride" });
      return null;
    }
    if (freshRide.seats < seatCount) {
      toast({ type: "error", title: "Not enough seats", message: "Someone just took the last seats." });
      return null;
    }
    try {
      const { data: mine } = await getRideBookings({ userId, rideId });
      if (mine.some((b) => ACTIVE.includes(b.status))) {
        toast({ type: "info", title: "You've already requested this ride", message: "Check My rides for its status." });
        return null;
      }
    } catch (err) {
      toast({ type: "error", title: "Couldn't check your requests", message: err.message });
      return null;
    }

    const payload = {
      id: `rb-${crypto.randomUUID()}`,
      rideId,
      ...(freshRide.driverId ? { driverId: freshRide.driverId } : {}),
      seatCount,
      total: freshRide.price * seatCount,
      status: "Pending",
      note: note.trim().slice(0, 240),
      ride: { ...freshRide },
      userId,
      passengerName: user.name,
      passengerPhone: user.phone,
      createdAt: new Date().toISOString(),
      payment: { status: "unpaid" },
    };
    try {
      const created = await createRideBooking(payload);
      setRideBookings((current) => [created, ...current]);
      return created;
    } catch (err) {
      toast({ type: "error", title: "Couldn't send request", message: err.message });
      return null;
    }
  }

  // Driver approves or declines a passenger. Returns true on success.
  async function respondToRideRequest(bookingId, accept) {
    const req = driverRequests.find((b) => b.id === bookingId);
    if (!req) return false;

    if (!accept) {
      try {
        await updateRideBooking(bookingId, { status: "Declined", respondedAt: new Date().toISOString() });
        setDriverRequests((cur) => cur.map((b) => (b.id === bookingId ? { ...b, status: "Declined" } : b)));
        return true;
      } catch (err) {
        toast({ type: "error", title: "Couldn't decline request", message: err.message });
        return false;
      }
    }

    // Approve: re-read the ride so two approvals can't oversell the seats.
    let freshRide;
    try {
      freshRide = await getRide(req.rideId);
    } catch (err) {
      toast({ type: "error", title: "Couldn't load ride", message: err.message });
      return false;
    }
    if (freshRide.seats < req.seatCount) {
      toast({ type: "error", title: "Not enough seats left", message: `Only ${freshRide.seats} seat${freshRide.seats === 1 ? "" : "s"} remain. Decline this request or free a seat.` });
      return false;
    }
    try {
      await updateRideBooking(bookingId, { status: "Confirmed", respondedAt: new Date().toISOString() });
    } catch (err) {
      toast({ type: "error", title: "Couldn't approve request", message: err.message });
      return false;
    }
    const newSeats = freshRide.seats - req.seatCount;
    try {
      await updateRide(req.rideId, { seats: newSeats });
    } catch (err) {
      await updateRideBooking(bookingId, { status: "Pending" }).catch(() => {});
      toast({ type: "error", title: "Approval reversed", message: `Seats couldn't be updated. ${err.message}` });
      return false;
    }
    setDriverRequests((cur) => cur.map((b) => (b.id === bookingId ? { ...b, status: "Confirmed" } : b)));
    setRides((cur) => cur.map((r) => (String(r.id) === String(req.rideId) ? { ...r, seats: newSeats } : r)));
    rideSystemMessage(req.rideId, `${req.passengerName} joined the ride (${req.seatCount} seat${req.seatCount > 1 ? "s" : ""}).`);
    return true;
  }

  // Passenger withdraws a pending request or leaves an approved ride.
  async function cancelRideBooking(bookingId) {
    const booking = rideBookings.find((b) => b.id === bookingId);
    if (!booking) return;
    const wasConfirmed = booking.status === "Confirmed";
    const paidOnline = booking.payment?.status === "paid";
    const payment = paidOnline ? { ...booking.payment, status: "refund_pending" } : booking.payment;

    try {
      await updateRideBooking(bookingId, { status: "Cancelled", cancelledAt: new Date().toISOString(), ...(payment ? { payment } : {}) });
      setRideBookings((cur) => cur.map((b) => (b.id === bookingId ? { ...b, status: "Cancelled", payment } : b)));
    } catch (err) {
      toast({ type: "error", title: "Couldn't cancel ride", message: err.message });
      return;
    }

    if (wasConfirmed) {
      try {
        const freshRide = await getRide(booking.rideId);
        const restored = Math.min(freshRide.seats + booking.seatCount, freshRide.seatsTotal ?? Infinity);
        await updateRide(booking.rideId, { seats: restored });
        setRides((cur) => cur.map((r) => (String(r.id) === String(booking.rideId) ? { ...r, seats: restored } : r)));
      } catch (err) {
        toast({ type: "error", title: "Seats may not be fully restored", message: err.message });
      }
      rideSystemMessage(booking.rideId, `${booking.passengerName || "A passenger"} left the ride.`);
    }
    if (paidOnline) {
      toast({ type: "info", title: "Refund requested", message: "Your online payment will be refunded to the original method." });
    }
  }

  // ── Payments ──────────────────────────────────────────────────────────────
  // Called by <PaymentModal> AFTER the server has verified the payment signature.
  // Saves a receipt and marks the booking as paid. Returns true/false.
  async function completePayment(info) {
    const summary = {
      status: info.method === "cash" ? "cash" : "paid",
      method: info.method,
      gateway: info.gateway,
      amount: info.amount,
      paidAt: new Date().toISOString(),
      ...(info.paymentId ? { txnId: info.paymentId } : {}),
      ...(info.orderId ? { orderId: info.orderId } : {}),
    };
    try {
      await createPayment({
        id: info.paymentId ? `pay-${info.paymentId}` : `pay-${crypto.randomUUID()}`,
        userId,
        kind: info.kind,
        refId: info.refId,
        ...summary,
      });
      if (info.kind === "ride") {
        await updateRideBooking(info.refId, { payment: summary });
        setRideBookings((cur) => cur.map((b) => (b.id === info.refId ? { ...b, payment: summary } : b)));
      } else {
        await updateBooking(info.refId, { payment: summary });
        setBookings((cur) => cur.map((b) => (b.id === info.refId ? { ...b, payment: summary } : b)));
      }
      return true;
    } catch (err) {
      toast({ type: "error", title: "Couldn't save your receipt", message: `${err.message} Payment ref: ${info.paymentId || "n/a"}` });
      return false;
    }
  }

  // ── Context value ─────────────────────────────────────────────────────────
  const value = {
    user,
    userId,
    userInitials: initials(user?.name),
    authReady,
    mode,
    verification,
    vehicles: vehiclesNear,
    origin: effectiveOrigin,
    setOrigin,
    locateMe,
    status,
    loadError,
    bookings,
    hostRequests,
    favorites,
    conversations,
    rides,
    rideBookings,
    driverRequests,
    earningsHistory,
    loadAll,
    refreshQuiet,
    loadVehicles,
    signIn,
    signOut,
    updateProfile,
    verify,
    setMode,
    toggleFavorite,
    addVehicle,
    updateVehicle: updateVehicleAction,
    removeVehicle,
    addBooking,
    cancelBooking,
    respondToRequest,
    sendMessage,
    receiveMessage,
    markRead,
    ensureConversation,
    addRide,
    requestRide,
    joinRide: requestRide, // old name, kept so nothing else breaks
    respondToRideRequest,
    cancelRideBooking,
    completePayment,
    processPhoto,
  };

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}
