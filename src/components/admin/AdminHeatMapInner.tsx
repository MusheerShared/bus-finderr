"use client";

import "leaflet/dist/leaflet.css";
import { cellToLatLng } from "h3-js";
import { CircleMarker, MapContainer, Popup, TileLayer } from "react-leaflet";

interface Feature {
  type: "Feature";
  geometry: { type: "Polygon"; coordinates: number[][][] };
  properties: { hexId: string; count: number };
}

export default function AdminHeatMapInner({
  features,
  onSelect,
}: {
  features: Feature[];
  onSelect: (hexId: string, coord: [number, number]) => void;
}) {
  return (
    <MapContainer center={[12.885, 74.855]} zoom={12} className="h-full w-full">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      {features.map((feature) => {
        const [lat, lng] = cellToLatLng(feature.properties.hexId);
        return (
          <CircleMarker
            key={feature.properties.hexId}
            center={[lat, lng]}
            radius={8}
            pathOptions={{
              color: "#1d4ed8",
              fillColor: "#3b82f6",
              fillOpacity: Math.min(0.7, 0.2 + feature.properties.count / 50),
            }}
          >
            <Popup>
              <div className="text-xs">
                <p>
                  <strong>{feature.properties.hexId}</strong>
                </p>
                <p>{feature.properties.count} searches</p>
                <button
                  type="button"
                  onClick={() => onSelect(feature.properties.hexId, [lat, lng])}
                  className="mt-2 min-h-11 cursor-pointer rounded bg-brand px-3 text-white"
                >
                  Propose new stop here
                </button>
              </div>
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
