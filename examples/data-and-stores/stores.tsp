/** A music service's catalogue in four stores at once: Postgres for the truth, Meilisearch to find, Cassandra for plays, Mongo for playlists. */

newtype ArtistId = uuid;
newtype AlbumId = uuid;
newtype UserId = uuid;

/** Who may stream a track, by region. Stored as its name. */
enum Availability { Everywhere, RegionLocked, Withdrawn }

/** An artist: a Postgres row. */
@table
record Artist {
    @key id: ArtistId;
    name: str;
    country: str;
    albums: many Album.artist;
}

/** An album. */
@table
record Album {
    @key id: AlbumId;
    artist: Ref<Artist>;
    title: str;
    released: date;
    tracks: many Track.album;
}

/** A track: keyed by its album, its disc and its number together, and also a search document built from the row. */
@table
@search(.meilisearch, index = "tracks")
record Track {
    @key album: Ref<Album>;
    @key disc: u8;
    @key n: u16;
    @searchable title: str;
    @searchable artistName: str;
    @filterable @sortable availability: Availability;
    @filterable released: date;
    length: duration;
    isrc: str;
    @vector(dims = 512) sound: vector<f32, 512>;
}

@unique(Track.isrc)
@index(Track.album, Track.availability)

/** Every play, newest first, one partition per listener. */
@wide(.cassandra, table = "plays_by_user")
record Play {
    @partition user: UserId;
    @cluster(order = .desc) at: instant;
    @cluster seq: u32;
    track: Track.Key;
    secondsPlayed: u32;
}

/** A playlist as its owner shaped it: one document, its tracks and notes nested. */
@document(.mongodb, collection = "playlists")
record Playlist {
    @key id: uuid;
    owner: UserId;
    title: str;
    entries: list[Entry];
    @embedded cover: Cover;
    @index updated: instant;
}

/** One entry of a playlist: a track and the owner's note on it. */
record Entry(track: Track.Key, note: ?str = None);

/** A playlist's cover image. */
record Cover(url: str, width: u16, height: u16);

/** An album's page: the row, its tracks, and how often this listener played each lately. */
async function albumPage(id: AlbumId, user: UserId): !AlbumPage {
    let album = try Albums[id];
    let tracks = try await album.tracks;
    let recent = Plays[user] |> take(500) |> list;
    let counts = tracks
        |> map(track => (track.Key, playsOf(recent, track)))
        |> dict;
    AlbumPage(album, tracks, counts)
}

/** How many of the plays are of this track. */
function playsOf(plays: list[Play], t: Track): uint =>
    plays |> filter(play => play.track == t.Key) |> count;

/** The track a recording code names, if the catalogue has it. */
async function byIsrc(isrc: str): ?Track {
    Tracks.by(isrc)
}

/** Tracks matching the words typed that can be streamed everywhere, newest first. */
async function search(words: str): !list[Track] {
    try await Tracks.search(
        words,
        filter = track => track.availability == .Everywhere,
        sort = track => track.released,
    )
}

/** What an album's page shows. */
record AlbumPage(album: Album, tracks: list[Track], plays: dict[Track.Key, int]);
