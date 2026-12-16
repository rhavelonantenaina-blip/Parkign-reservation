import { VehicleCategory } from '@backend';

export interface VehicleMediaSpec {
  id: VehicleCategory;
  imageUrl: string;
  labelFr: string;
  labelEn: string;
  metaFr: string;
  metaEn: string;
  specFr: string;
  specEn: string;
  altFr: string;
  altEn: string;
}

export const FACILITY_PARKING_IMAGE = '/assets/vehicles/parking_cars_facility.jpg';

export const VEHICLE_MEDIA_LIST: VehicleMediaSpec[] = [
  {
    id: 'citadine',
    imageUrl: '/assets/vehicles/vehicle_citadine.jpg',
    labelFr: 'Citadine',
    labelEn: 'Compact',
    metaFr: '5 sites',
    metaEn: '5 sites',
    specFr: 'Gabarit standard · 4,2 m',
    specEn: 'Standard footprint · 4.2 m',
    altFr: 'Citadine blanche stationnée en studio',
    altEn: 'White compact hatchback studio photo',
  },
  {
    id: 'suv',
    imageUrl: '/assets/vehicles/vehicle_suv.jpg',
    labelFr: 'SUV / 4×4',
    labelEn: 'SUV / 4×4',
    metaFr: '5 sites',
    metaEn: '5 sites',
    specFr: 'Hauteur 1,7 m · Place confortable',
    specEn: 'Height 1.7 m · Comfort bay',
    altFr: 'SUV 4x4 blanc en vue studio trois-quarts',
    altEn: 'White urban SUV studio photo',
  },
  {
    id: 'utilitaire',
    imageUrl: '/assets/vehicles/vehicle_utilitaire.jpg',
    labelFr: 'Utilitaire',
    labelEn: 'Van',
    metaFr: '3 sites larges',
    metaEn: '3 wide bays',
    specFr: 'Allée large · Accès facile',
    specEn: 'Wide aisle · Easy bay access',
    altFr: 'Véhicule utilitaire blanc en studio',
    altEn: 'White compact delivery van studio photo',
  },
  {
    id: 'moto',
    imageUrl: '/assets/vehicles/vehicle_moto.jpg',
    labelFr: 'Deux-roues',
    labelEn: 'Moto',
    metaFr: 'Accès dédié',
    metaEn: 'Dedicated lane',
    specFr: 'Zone couverte · Arceau sécurisé',
    specEn: 'Covered zone · Secured anchor',
    altFr: 'Scooter électrique blanc avec jantes corail en studio',
    altEn: 'White electric urban scooter studio photo',
  },
];

export const VEHICLE_MEDIA_MAP: Record<VehicleCategory, VehicleMediaSpec> = {
  citadine: VEHICLE_MEDIA_LIST[0],
  suv: VEHICLE_MEDIA_LIST[1],
  utilitaire: VEHICLE_MEDIA_LIST[2],
  moto: VEHICLE_MEDIA_LIST[3],
};
