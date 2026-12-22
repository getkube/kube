package app.kube.music;

import android.app.Activity;
import android.animation.ValueAnimator;
import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.OutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "KubePlayer")
public class KubePlayerPlugin extends Plugin {
    private final java.util.concurrent.ExecutorService downloads = java.util.concurrent.Executors.newSingleThreadExecutor();
    private ListenableFuture<MediaController> future;
    private MediaController controller;
    private ValueAnimator fade;
    private float desiredVolume = 1f;
    private boolean fadeOnPlay;
    private void cancelFade() { if (fade != null) { fade.removeAllListeners(); fade.cancel(); fade = null; } }
    private void fadeTo(float target, boolean pauseAfter) {
        cancelFade();
        final float startVolume = controller.getVolume();
        fade = ValueAnimator.ofFloat(0f, 1f);
        fade.setDuration(250);
        fade.addUpdateListener(value -> controller.setVolume(startVolume + ((pauseAfter ? 0f : desiredVolume) - startVolume) * (float)value.getAnimatedValue()));
        fade.addListener(new AnimatorListenerAdapter() { @Override public void onAnimationEnd(Animator animation) { if (pauseAfter) { controller.pause(); controller.setVolume(desiredVolume); } fade = null; } });
        fade.start();
    }
    @Override public void load() {
        getActivity().runOnUiThread(() -> {
            SessionToken token = new SessionToken(getContext(), new ComponentName(getContext(), PlaybackService.class));
            future = new MediaController.Builder(getContext(), token).buildAsync();
            future.addListener(() -> { try { controller = future.get(); controller.addListener(new Player.Listener() { @Override public void onIsPlayingChanged(boolean playing) { if (playing && fadeOnPlay) { fadeOnPlay = false; fadeTo(desiredVolume, false); } } }); } catch (Exception ignored) {} }, ContextCompat.getMainExecutor(getContext()));
        });
    }
    private void withPlayer(PluginCall call, Runnable action) {
        getActivity().runOnUiThread(() -> {
            if (controller == null) { call.reject("Playback service is not connected yet. Please retry."); return; }
            try { action.run(); } catch (Exception e) { call.reject(e.getMessage(), e); }
        });
    }
    private MediaItem item(String url, String title, String artist, String id) {
        Uri uri = Uri.parse(url);
        if (url.equals("offline:" + id)) uri = Uri.fromFile(audioFile(id, false));
        else if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null) throw new IllegalArgumentException("Only HTTPS streams are supported");
        return new MediaItem.Builder().setUri(uri).setMediaId(id).setMediaMetadata(new MediaMetadata.Builder().setTitle(title).setArtist(artist).build()).build();
    }
    @PluginMethod public void play(PluginCall call) {
        withPlayer(call, () -> {
            cancelFade(); desiredVolume = (float)Math.max(0, Math.min(1, call.getDouble("volume", (double)desiredVolume))); fadeOnPlay = !call.getBoolean("paused", false); controller.setVolume(fadeOnPlay ? 0f : desiredVolume);
            controller.setMediaItem(item(call.getString("url", ""), call.getString("title", ""), call.getString("artist", ""), call.getString("id", "")), (long)(Math.max(0, call.getDouble("position", 0.0)) * 1000));
            controller.prepare(); controller.setPlayWhenReady(!call.getBoolean("paused", false)); call.resolve();
        });
    }
    @PluginMethod public void upcoming(PluginCall call) {
        withPlayer(call, () -> {
            try {
                JSONArray items = call.getArray("tracks", new com.getcapacitor.JSArray());
                List<MediaItem> next = new ArrayList<>();
                for (int i = 0; i < items.length(); i++) { JSONObject t = items.getJSONObject(i); next.add(item(t.getString("url"), t.getString("title"), t.getString("artist"), t.getString("id"))); }
                int current = controller.getCurrentMediaItemIndex();
                if (current + 1 < controller.getMediaItemCount()) controller.removeMediaItems(current + 1, controller.getMediaItemCount());
                controller.addMediaItems(next); call.resolve();
            } catch (Exception e) { call.reject("Invalid queue", e); }
        });
    }
    @PluginMethod public void repeat(PluginCall call) { withPlayer(call, () -> { String mode = call.getString("mode", "off"); controller.setRepeatMode("one".equals(mode) ? Player.REPEAT_MODE_ONE : "all".equals(mode) ? Player.REPEAT_MODE_ALL : Player.REPEAT_MODE_OFF); call.resolve(); }); }
    @PluginMethod public void resume(PluginCall call) { withPlayer(call, () -> { cancelFade(); if (!controller.isPlaying()) { controller.setVolume(0f); fadeOnPlay = true; controller.play(); } else { fadeOnPlay = false; fadeTo(desiredVolume, false); } call.resolve(); }); }
    @PluginMethod public void pause(PluginCall call) { withPlayer(call, () -> { fadeOnPlay = false; if (controller.isPlaying()) fadeTo(0f, true); else { cancelFade(); controller.pause(); } call.resolve(); }); }
    @PluginMethod public void stop(PluginCall call) { withPlayer(call, () -> { cancelFade(); fadeOnPlay = false; controller.stop(); controller.clearMediaItems(); call.resolve(); }); }
    @PluginMethod public void seek(PluginCall call) { withPlayer(call, () -> { controller.seekTo((long)(Math.max(0, call.getDouble("seconds", 0.0)) * 1000)); call.resolve(); }); }
    @PluginMethod public void volume(PluginCall call) { withPlayer(call, () -> { desiredVolume = (float)Math.max(0, Math.min(1, call.getDouble("value", 1.0))); if (fade == null && !fadeOnPlay) controller.setVolume(desiredVolume); call.resolve(); }); }
    @PluginMethod public void status(PluginCall call) {
        withPlayer(call, () -> {
            JSObject value = new JSObject();
            value.put("playing", controller.isPlaying());
            value.put("loading", controller.getPlayWhenReady() && controller.getPlaybackState() == Player.STATE_BUFFERING);
            value.put("buffered", Math.max(0, controller.getBufferedPosition() - controller.getCurrentPosition()) / 1000.0);
            value.put("position", controller.getCurrentPosition() / 1000.0);
            value.put("duration", Math.max(0, controller.getDuration()) / 1000.0);
            value.put("ended", controller.getPlaybackState() == Player.STATE_ENDED);
            value.put("id", controller.getCurrentMediaItem() == null ? "" : controller.getCurrentMediaItem().mediaId);
            if (controller.getPlayerError() != null) value.put("error", controller.getPlayerError().getMessage());
            call.resolve(value);
        });
    }
    private File audioFile(String id, boolean temporary) {
        if (!id.matches("[a-zA-Z0-9_-]{11}")) throw new IllegalArgumentException("Invalid track");
        return new File(temporary ? getContext().getCacheDir() : getContext().getFilesDir(), "audio-" + id);
    }
    @PluginMethod public void hasDownload(PluginCall call) {
        JSObject result = new JSObject();
        result.put("exists", audioFile(call.getString("id",""),false).length() > 0);
        call.resolve(result);
    }
    @PluginMethod public void deleteDownload(PluginCall call) {
        File file = audioFile(call.getString("id",""),false);
        if (file.exists() && !file.delete()) call.reject("Could not remove audio");
        else call.resolve();
    }
    @PluginMethod public void downloadAudio(PluginCall call) {
        downloads.execute(() -> {
            File part = null;
            HttpsURLConnection connection = null;
            try {
                File dest = audioFile(call.getString("id",""),call.getBoolean("temporary",false));
                URL source = new URL(call.getString("url",""));
                if (!source.getProtocol().equals("https") || source.getUserInfo()!=null ||
                    !(source.getPath().equals("/videoplayback") || source.getPath().equals("/latest_version")))
                    throw new IllegalArgumentException("Invalid stream");
                connection = (HttpsURLConnection)source.openConnection();
                connection.setConnectTimeout(15000);
                connection.setReadTimeout(30000);
                String mime = connection.getContentType();
                long expected = connection.getContentLengthLong();
                if (connection.getResponseCode()!=200 || mime==null ||
                    !(mime.startsWith("audio/") || mime.startsWith("application/octet-stream")))
                    throw new IllegalArgumentException("No audio");
                part = File.createTempFile("audio-", ".part", dest.getParentFile());
                long total=0;
                try (InputStream in=connection.getInputStream(); OutputStream out=new FileOutputStream(part)) {
                    byte[] buffer=new byte[65536];
                    for(int n; (n=in.read(buffer))!=-1;) {
                        total+=n;
                        if(total>150L*1024*1024) throw new IllegalArgumentException("Track too large");
                        out.write(buffer,0,n);
                    }
                }
                if(total==0 || (expected>0 && total!=expected) || !part.renameTo(dest))
                    throw new IllegalStateException("Incomplete download");
                JSObject result=new JSObject(); result.put("size",total); call.resolve(result);
            } catch(Exception e) {call.reject("Could not download audio",e);}
            finally {
                if(part!=null) part.delete();
                if(connection!=null) connection.disconnect();
            }
        });
    }
    @PluginMethod public void exportAudio(PluginCall call) {
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("type","audio/*")).putExtra(Intent.EXTRA_TITLE,call.getString("name","Kube audio"));
        startActivityForResult(call,intent,"audioCreated");
    }
    @ActivityCallback private void audioCreated(PluginCall call, ActivityResult result) {
        if(call==null)return;
        downloads.execute(() -> {
            boolean temporary=call.getBoolean("temporary",false);
            File file=audioFile(call.getString("id",""),temporary);
            try {
                if(result.getResultCode()!=Activity.RESULT_OK || result.getData()==null || result.getData().getData()==null){
                    call.resolve(); return;
                }
                try (InputStream in=new FileInputStream(file);
                     OutputStream out=getContext().getContentResolver().openOutputStream(result.getData().getData())) {
                    if(out==null) throw new IllegalStateException("No destination");
                    byte[] buffer=new byte[65536];
                    for(int n;(n=in.read(buffer))!=-1;)out.write(buffer,0,n);
                }
                call.resolve();
            } catch(Exception e){call.reject("Could not save audio",e);}
            finally {if(temporary) file.delete();}
        });
    }
    @PluginMethod public void exportBackup(PluginCall call) {
        String content = call.getString("content", "");
        if (content.length() > 20000000) { call.reject("Backup too large"); return; }
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("application/json").putExtra(Intent.EXTRA_TITLE, "kube-backup.json");
        startActivityForResult(call, intent, "backupCreated");
    }
    @ActivityCallback private void backupCreated(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) { call.reject("Export cancelled"); return; }
        try (OutputStream stream = getContext().getContentResolver().openOutputStream(result.getData().getData())) {
            if (stream == null) throw new IllegalStateException("Could not open destination");
            stream.write(call.getString("content", "").getBytes(StandardCharsets.UTF_8)); call.resolve();
        } catch (Exception e) { call.reject("Could not save backup", e); }
    }
    @Override protected void handleOnDestroy() { downloads.shutdownNow(); if (future != null) MediaController.releaseFuture(future); }
}
