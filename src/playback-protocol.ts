import { z } from 'zod';
import { trackSchema, type Track } from './model';

// Never relay stream URLs, thumbnails, account details or local file paths.
const song = trackSchema.pick({videoId:true,title:true,author:true,authorId:true,lengthSeconds:true,
  explicit:true,musicSource:true,musicVerified:true,artists:true});
export const wireTrack = (track:Track) => song.parse(track);
const songs = z.array(song).min(1).max(2000);
const position = z.number().nonnegative();
const level = z.number().min(0).max(1);
const index = z.number().int().min(0).max(1999);
export const command = z.discriminatedUnion('action', [
  z.object({action:z.enum(['pause','resume','previous','next','repeat','shuffle','stop'])}),
  z.object({action:z.literal('quality'),value:z.enum(['high','normal','low'])}),
  z.object({action:z.literal('seek'), value:position, id:trackSchema.shape.videoId}),
  z.object({action:z.literal('volume'), value:level}),
  z.object({action:z.enum(['enqueue','playNext']), track:song}),
  z.object({action:z.literal('play'), track:song, queue:songs}),
  z.object({action:z.literal('remove'), index, revision:z.string().uuid()}),
  z.object({action:z.literal('reorder'), from:index, to:index, revision:z.string().uuid()}),
]);
export type Command = z.infer<typeof command>;
export const statusSchema = z.object({
  playing:z.boolean(),loading:z.boolean(),index,position,duration:position,volume:level,
  buffered:position,bufferTarget:position,qualityLabel:z.string().max(160),
  audioQuality:z.enum(['high','normal','low']).optional(),
  repeat:z.enum(['one','all','off']),error:z.string().max(300),
});
export const playbackMessage = z.discriminatedUnion('kind',[
  z.object({kind:z.literal('publish'),host:z.string().uuid(),label:z.string().max(60),
    revision:z.string().uuid(),queue:songs.optional(),state:statusSchema,ack:z.number().int().nonnegative()}),
  z.object({kind:z.literal('control'),host:z.string().uuid(),command}),
  z.object({kind:z.literal('release'),host:z.string().uuid()}),
]);
export type RemoteState = z.infer<typeof statusSchema>;
export const leaseMs = 20000;
