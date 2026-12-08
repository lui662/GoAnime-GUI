export namespace gui {
	
	export class DownloadedFile {
	    name: string;
	    path: string;
	    size: number;
	    // Go type: time
	    modified: any;
	
	    static createFrom(source: any = {}) {
	        return new DownloadedFile(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.name = source["name"];
	        this.path = source["path"];
	        this.size = source["size"];
	        this.modified = this.convertValues(source["modified"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class GenreCatalogAnime {
	    id: number;
	    name: string;
	    imageUrl: string;
	    genres: string[];
	
	    static createFrom(source: any = {}) {
	        return new GenreCatalogAnime(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.name = source["name"];
	        this.imageUrl = source["imageUrl"];
	        this.genres = source["genres"];
	    }
	}
	export class GenreCatalogPage {
	    anime: GenreCatalogAnime[];
	    hasNextPage: boolean;
	    page: number;
	
	    static createFrom(source: any = {}) {
	        return new GenreCatalogPage(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.anime = this.convertValues(source["anime"], GenreCatalogAnime);
	        this.hasNextPage = source["hasNextPage"];
	        this.page = source["page"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class UserData {
	    favorites: types.Anime[];
	    watched: Record<string, boolean>;
	
	    static createFrom(source: any = {}) {
	        return new UserData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.favorites = this.convertValues(source["favorites"], types.Anime);
	        this.watched = source["watched"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace types {
	
	export class CoverImages {
	    Large: string;
	    Medium: string;
	
	    static createFrom(source: any = {}) {
	        return new CoverImages(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Large = source["Large"];
	        this.Medium = source["Medium"];
	    }
	}
	export class Title {
	    Romaji: string;
	    English: string;
	
	    static createFrom(source: any = {}) {
	        return new Title(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Romaji = source["Romaji"];
	        this.English = source["English"];
	    }
	}
	export class AniListDetails {
	    ID: number;
	    IDMal: number;
	    Title?: Title;
	    Description: string;
	    Genres: string[];
	    AverageScore: number;
	    Episodes: number;
	    Status: string;
	    CoverImage?: CoverImages;
	
	    static createFrom(source: any = {}) {
	        return new AniListDetails(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ID = source["ID"];
	        this.IDMal = source["IDMal"];
	        this.Title = this.convertValues(source["Title"], Title);
	        this.Description = source["Description"];
	        this.Genres = source["Genres"];
	        this.AverageScore = source["AverageScore"];
	        this.Episodes = source["Episodes"];
	        this.Status = source["Status"];
	        this.CoverImage = this.convertValues(source["CoverImage"], CoverImages);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SkipTime {
	    Start: number;
	    End: number;
	
	    static createFrom(source: any = {}) {
	        return new SkipTime(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Start = source["Start"];
	        this.End = source["End"];
	    }
	}
	export class SkipTimes {
	    Op?: SkipTime;
	    Ed?: SkipTime;
	
	    static createFrom(source: any = {}) {
	        return new SkipTimes(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Op = this.convertValues(source["Op"], SkipTime);
	        this.Ed = this.convertValues(source["Ed"], SkipTime);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class TitleDetails {
	    Romaji: string;
	    English: string;
	    Japanese: string;
	
	    static createFrom(source: any = {}) {
	        return new TitleDetails(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Romaji = source["Romaji"];
	        this.English = source["English"];
	        this.Japanese = source["Japanese"];
	    }
	}
	export class Episode {
	    Number: string;
	    Num: number;
	    URL: string;
	    Title?: TitleDetails;
	    Aired: string;
	    Duration: number;
	    IsFiller: boolean;
	    IsRecap: boolean;
	    Synopsis: string;
	    SkipTimes?: SkipTimes;
	    Season: number;
	    Audio: string;
	
	    static createFrom(source: any = {}) {
	        return new Episode(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Number = source["Number"];
	        this.Num = source["Num"];
	        this.URL = source["URL"];
	        this.Title = this.convertValues(source["Title"], TitleDetails);
	        this.Aired = source["Aired"];
	        this.Duration = source["Duration"];
	        this.IsFiller = source["IsFiller"];
	        this.IsRecap = source["IsRecap"];
	        this.Synopsis = source["Synopsis"];
	        this.SkipTimes = this.convertValues(source["SkipTimes"], SkipTimes);
	        this.Season = source["Season"];
	        this.Audio = source["Audio"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class Anime {
	    Name: string;
	    URL: string;
	    ImageURL: string;
	    Episodes: Episode[];
	    AnilistID: number;
	    MalID: number;
	    Source: string;
	    Details?: AniListDetails;
	
	    static createFrom(source: any = {}) {
	        return new Anime(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Name = source["Name"];
	        this.URL = source["URL"];
	        this.ImageURL = source["ImageURL"];
	        this.Episodes = this.convertValues(source["Episodes"], Episode);
	        this.AnilistID = source["AnilistID"];
	        this.MalID = source["MalID"];
	        this.Source = source["Source"];
	        this.Details = this.convertValues(source["Details"], AniListDetails);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	
	
	export class Season {
	    Number: number;
	    Audios: string[];
	
	    static createFrom(source: any = {}) {
	        return new Season(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Number = source["Number"];
	        this.Audios = source["Audios"];
	    }
	}
	
	
	

}

