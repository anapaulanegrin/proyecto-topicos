import mongoose from 'mongoose';
import { z } from 'zod';

export class PermanentMessageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PermanentMessageError';
  }
}

const interactionSchema = z.object({
  eventId: z.string().trim().min(1),
  userId: z
    .string()
    .trim()
    .min(1)
    .refine((val) => val !== 'usr_0000', {
      message: 'userId anónimo (usr_0000) no puede publicar reseñas',
    }),
  userName: z.string().trim().min(1),
  movieId: z
    .string()
    .trim()
    .refine((val) => mongoose.Types.ObjectId.isValid(val), {
      message: 'movieId no es un ObjectId válido',
    }),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(1),
  date: z.string().optional(),
});

export async function processInteraction(rawPayload) {
  const parsedResult = interactionSchema.safeParse(rawPayload);
  if (!parsedResult.success) {
    const details = parsedResult.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new PermanentMessageError(`Payload inválido: ${details}`);
  }

  const data = parsedResult.data;
  const movieObjectId = new mongoose.Types.ObjectId(data.movieId);

  const db = mongoose.connection.db;
  if (!db) {
    throw new Error('Conexión a MongoDB no disponible');
  }

  const moviesClean = db.collection('movies_clean');
  const reviewsClean = db.collection('reviews_clean');

  const movieExists = await moviesClean.findOne(
    { _id: movieObjectId },
    { projection: { _id: 1 } }
  );

  if (!movieExists) {
    throw new PermanentMessageError(
      `La película ${data.movieId} no existe en movies_clean (evento ${data.eventId})`
    );
  }

  const parsedDate = data.date ? new Date(data.date) : new Date();
  const reviewDate = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
  const now = new Date();

  await reviewsClean.findOneAndUpdate(
    { user_id: data.userId, movie_id: movieObjectId },
    {
      $set: {
        user_id: data.userId,
        user_name: data.userName,
        movie_id: movieObjectId,
        rating: data.rating,
        comment: data.comment,
        date: reviewDate,
        source: 'USER_LIVE',
        lastEventId: data.eventId,
        updatedAt: now,
      },
      $setOnInsert: {
        createdAt: now,
      },
    },
    { upsert: true }
  );

  const [stats] = await reviewsClean
    .aggregate([
      { $match: { movie_id: movieObjectId } },
      {
        $group: {
          _id: null,
          avgRating: { $avg: '$rating' },
          reviewCount: { $sum: 1 },
        },
      },
    ])
    .toArray();

  const communityStats = {
    avgRating: stats ? Number(stats.avgRating.toFixed(2)) : data.rating,
    reviewCount: stats ? stats.reviewCount : 1,
  };

  await moviesClean.updateOne(
    { _id: movieObjectId },
    { $set: { communityStats } }
  );

  return {
    eventId: data.eventId,
    movieId: data.movieId,
    userId: data.userId,
    communityStats,
  };
}
