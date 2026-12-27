//! IP başına istek sınırı. Sayaçlar bellekte durur, süresi dolanlar silinir.

use std::{
    collections::HashMap,
    net::{IpAddr, Ipv6Addr},
    sync::Mutex,
    time::{Duration, Instant},
};

const PENCERE: Duration = Duration::from_secs(15 * 60);

/// Adres -> (istek sayısı, pencerenin başlangıcı)
type Sayaclar = HashMap<IpAddr, (u32, Instant)>;

pub struct Sinir {
    en_cok: u32,
    /// Sayaçlar ve son temizlik anı
    kayit: Mutex<(Sayaclar, Instant)>,
}

impl Sinir {
    pub fn yeni(en_cok: u32) -> Self {
        Self {
            en_cok,
            kayit: Mutex::new((HashMap::new(), Instant::now())),
        }
    }

    pub fn izin(&self, ip: IpAddr) -> bool {
        // IPv6'da tek kişi bütün bir /64 bloğuna sahip olabilir.
        let ip = match ip.to_canonical() {
            IpAddr::V6(v) => IpAddr::V6(Ipv6Addr::from_bits(v.to_bits() >> 64 << 64)),
            v4 => v4,
        };
        let simdi = Instant::now();
        let mut kilit = self.kayit.lock().unwrap_or_else(|z| z.into_inner());
        let (sayac, son_temizlik) = &mut *kilit;
        if simdi.duration_since(*son_temizlik) > Duration::from_secs(60) {
            sayac.retain(|_, (_, bas)| simdi.duration_since(*bas) < PENCERE);
            *son_temizlik = simdi;
        }
        let (adet, bas) = sayac.entry(ip).or_insert((0, simdi));
        if simdi.duration_since(*bas) >= PENCERE {
            (*adet, *bas) = (0, simdi);
        }
        *adet = adet.saturating_add(1);
        *adet <= self.en_cok
    }
}
