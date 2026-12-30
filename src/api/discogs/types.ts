// Only the fields Platter reads. Shapes checked against tests/fixtures.

type Pagination = {
  page: number
  pages: number
  per_page: number
  items: number
}

export type IdentityResponse = { id: number; username: string; resource_url: string; consumer_name: string }

export type SearchFormat = { name: string; qty: string; descriptions?: string[]; text?: string }

export type SearchResult = {
  id: number
  type: 'release' | 'master'
  title: string // "Artist - Title"
  year?: string
  country?: string
  format?: string[]
  formats?: SearchFormat[]
  label?: string[]
  catno?: string
  barcode?: string[]
  master_id?: number
  thumb?: string
  cover_image?: string
  uri: string // path on discogs.com
  user_data?: { in_wantlist: boolean; in_collection: boolean }
  genre?: string[]
  style?: string[]
}

export type SearchResponse = { pagination: Pagination; results: SearchResult[] }

export type SearchParams = {
  barcode?: string
  catno?: string
  artist?: string
  release_title?: string
  q?: string
  track?: string
  credit?: string // anyone credited, on the release or on a song
  label?: string // companies too, such as where it was mastered
  year?: string // or a range, 1970-1979
  country?: string
  format?: string
  genre?: string
  style?: string
}

export type Identifier = { type: string; value: string; description?: string }

export type Credit = { id?: number; name: string; anv?: string; role: string }

export type Track = {
  position: string
  title: string
  duration?: string
  type_?: string
  artists?: { id?: number; name: string; anv?: string; join?: string }[]
  extraartists?: Credit[]
  sub_tracks?: Track[] // the parts of a medley or a work
}

export type Release = {
  id: number
  title: string
  year?: number
  country?: string
  released?: string
  master_id?: number
  uri: string
  genres?: string[]
  styles?: string[]
  tracklist?: Track[]
  notes?: string
  artists: { id?: number; name: string; anv?: string; join?: string }[]
  labels: { name: string; catno: string }[]
  formats: SearchFormat[]
  identifiers: Identifier[]
  extraartists?: Credit[]
  companies?: { id?: number; name: string; entity_type_name: string }[]
  series?: { name: string }[]
  images?: { type: string; uri: string; uri150: string; width?: number; height?: number }[]
  thumb?: string
  imageCount?: number // in place of images on a copy kept longer than six hours
}

export type Folder = { id: number; name: string; count: number }
export type FoldersResponse = { folders: Folder[] }

export type CollectionField =
  | { id: number; name: string; type: 'dropdown'; position: number; public: boolean; options: string[] }
  | { id: number; name: string; type: 'textarea'; position: number; public: boolean; lines?: number }

export type FieldsResponse = { fields: CollectionField[] }

type BasicInformation = {
  id: number
  master_id: number
  title: string
  year: number
  thumb?: string
  cover_image?: string
  artists: { name: string }[]
  labels: { name: string; catno: string }[]
  formats: SearchFormat[]
  genres?: string[]
  styles?: string[]
}

export type CollectionItem = {
  id: number
  instance_id: number
  folder_id: number
  date_added: string
  rating: number
  basic_information: BasicInformation
  notes?: { field_id: number; value: string }[]
}

export type CollectionPage = { pagination: Pagination; releases: CollectionItem[] }

export type WantItem = { id: number; date_added?: string; basic_information: BasicInformation }
export type WantsPage = { pagination: Pagination; wants: WantItem[] }

export type AddResponse = { instance_id: number; resource_url: string }

export type MarketplaceStats = {
  num_for_sale: number | null
  lowest_price: { value: number; currency: string } | null
  blocked_from_sale: boolean
}

// Formatted in the user's currency, e.g. "$1,546.30"
export type CollectionValue = { minimum: string; median: string; maximum: string }

// Keyed by media condition, e.g. "Very Good Plus (VG+)"
export type PriceSuggestions = Record<string, { currency: string; value: number }>

export type UserProfile = { username: string; name?: string; avatar_url?: string; uri: string; curr_abbr?: string }
