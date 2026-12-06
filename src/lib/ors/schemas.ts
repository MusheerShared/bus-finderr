import { z } from "zod";

/** Minimal Zod schemas for the ORS responses we consume. */
const LngLat = z.tuple([z.number(), z.number()]);

const InstructionStep = z.object({
  instruction: z.string(),
  distance: z.number(),
  duration: z.number(),
  name: z.string().optional(),
  type: z.number().optional(),
});

export const DirectionsGeoJsonSchema = z.object({
  features: z
    .array(
      z.object({
        geometry: z.object({
          type: z.literal("LineString"),
          coordinates: z.array(LngLat),
        }),
        properties: z.object({
          summary: z.object({ distance: z.number(), duration: z.number() }),
          segments: z
            .array(z.object({ steps: z.array(InstructionStep) }))
            .default([]),
        }),
      }),
    )
    .min(1),
});

export const MatrixSchema = z.object({
  distances: z.array(z.array(z.number().nullable())),
  durations: z.array(z.array(z.number().nullable())),
});

const Polygon = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(z.array(LngLat)),
});
const MultiPolygon = z.object({
  type: z.literal("MultiPolygon"),
  coordinates: z.array(z.array(z.array(LngLat))),
});

export const IsochroneSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.union([Polygon, MultiPolygon]),
      properties: z.object({ range: z.number() }).passthrough(),
    }),
  ),
});

export const PeliasSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: LngLat }),
      properties: z
        .object({
          label: z.string().optional(),
          name: z.string().optional(),
          street: z.string().optional(),
          city: z.string().optional(),
          country: z.string().optional(),
        })
        .passthrough(),
    }),
  ),
});

export type DirectionsGeoJson = z.infer<typeof DirectionsGeoJsonSchema>;
export type MatrixResponse = z.infer<typeof MatrixSchema>;
export type IsochroneResponse = z.infer<typeof IsochroneSchema>;
export type PeliasResponse = z.infer<typeof PeliasSchema>;
