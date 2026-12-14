import { useEffect, useState } from "react";
import { findVehiclePhoto } from "../services/vehiclePhotos";
import VehicleArt from "./VehicleArt";

/**
 * Shows a vehicle's photo:
 *   1. the listing's own photo (uploaded or bundled), else
 *   2. a real photo of that model from Wikimedia Commons (credited), else
 *   3. the drawn silhouette, so the card is never empty.
 */
export default function VehiclePhoto({ vehicle, className = "vehicle-photo", showCredit = false }) {
  const [badSrc, setBadSrc] = useState(null);
  const [found, setFound] = useState(null);

  const own = vehicle.image && vehicle.image !== badSrc ? vehicle.image : null;

  useEffect(() => {
    if (own) return undefined;
    let cancelled = false;
    findVehiclePhoto(vehicle).then((hit) => {
      if (!cancelled) setFound(hit);
    });
    return () => {
      cancelled = true;
    };
  }, [own, vehicle]);

  const src = own || (found && found.url !== badSrc ? found.url : null);
  if (!src) return <VehicleArt type={vehicle.type} color={vehicle.color} />;

  const credited = !own && found;
  return (
    <>
      <img
        src={src}
        alt={vehicle.name}
        className={className}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setBadSrc(src)}
      />
      {showCredit && credited && (
        <a className="photo-credit" href={found.page} target="_blank" rel="noreferrer">
          Photo: {found.author}
          {found.license ? ` · ${found.license}` : ""} · Wikimedia Commons
        </a>
      )}
    </>
  );
}
