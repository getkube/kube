import {expect,test} from 'vitest';
import {defaultLibrary,type Track} from '../src/model';
import {catalogTracks,matchingArtists} from '../src/catalog';
import {quickDial} from '../src/recommendations';
import {wireTrack} from '../src/playback-protocol';

const song=(i:number):Track=>({videoId:String(i).padStart(11,'a'),author:'Test',authorId:'abc',title:'Song '+i,videoThumbnails:[],lengthSeconds:100});
test('explicit badges survive the playback protocol',()=>{
  const [marked,clean]=catalogTracks([1,2].map(i=>({item_type:'song',id:song(i).videoId,title:'Test',badges:i===1?[{icon_type:'MUSIC_EXPLICIT_BADGE'}]:[]})));
  expect(wireTrack(marked).explicit).toBe(true);
  expect(clean.explicit).toBeFalsy();
});
test('quick dial mixes repeats, recent discoveries and new music while respecting snoozes',()=>{
  const library=defaultLibrary();
  library.history=[1,2,1,3].map((i,at)=>({track:song(i),at,seconds:50,completed:false}));
  library.settings.hiddenUntil={[song(3).videoId]:100};
  library.hidden=[song(4).videoId];
  library.settings.allowExplicit=false;
  const results=[song(4),song(5),{...song(6),explicit:true}];
  expect(quickDial(library,results,99).map(t=>t.title)).toEqual(['Song 1','Song 2','Song 5']);
  expect(quickDial(library,results,100)[1].title).toBe('Song 3');
});

test('artist results require the artist name rather than a song match',()=>{
  const artist={author:'Beyoncé',authorId:'id',photo:'',description:''};
  expect(matchingArtists('beyonce',[artist])).toEqual([artist]);
  expect(matchingArtists('Halo',[artist])).toEqual([]);
  expect(matchingArtists('Beyoncé Halo',[artist])).toEqual([]);
});
