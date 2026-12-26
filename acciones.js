/**
 * acciones.js - Lógica interactiva, navegación suave y detección de tienda para Slabby
 */

// Respaldo automático de Google Analytics (GA4) para cualquier página futura que cargue acciones.js sin el include en <head>
(function ensureGoogleAnalytics() {
    const gaId = 'G-J548TYS65P';
    if (document.querySelector('script[src*="' + gaId + '"]')) return;
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
        window.gtag = function() { window.dataLayer.push(arguments); };
    }
    const script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtm.js?id=' + gaId;
    (document.head || document.documentElement).insertBefore(script, (document.head || document.documentElement).firstChild);
    window.gtag('js', new Date());
})();

document.addEventListener('DOMContentLoaded', () => {
    // =========================================================================
    // 0. Detección de OS móvil/tablet para redirección directa a la tienda
    // =========================================================================
    function getMobileStoreUrl() {
        const ua = navigator.userAgent || navigator.vendor || window.opera || '';
        const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const isAndroid = /android/i.test(ua);

        if (isIOS) {
            return 'https://apps.apple.com/us/app/slabby-climbing-terms-gear/id6818288177';
        } else if (isAndroid) {
            return 'https://play.google.com/store/apps/details?id=com.zega.sloper';
        } else {
            // Predeterminado en caso de dispositivo móvil no identificado
            return 'https://apps.apple.com/us/app/slabby-climbing-terms-gear/id6818288177';
        }
    }

    const storeRedirectButtons = document.querySelectorAll('.mobile-store-redirect-btn');
    storeRedirectButtons.forEach((btn) => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            window.location.href = getMobileStoreUrl();
        });
    });

    // Detección de página Home
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    const isHomePage = cleanPath === '' || cleanPath === '/' || cleanPath === '/index.html';

    // Animación de rebote (bounce) y zoom para los botones de las tiendas (App Store y Google Play)
    function triggerStoreBadgesBounce() {
        const badges = document.querySelectorAll('.store-badge, a[href*="apple.com"], a[href*="google.com"]');
        badges.forEach((badge) => {
            badge.classList.remove('store-badge-bounce');
            void badge.offsetWidth; // Forzar reflow para reiniciar la animación CSS
            badge.classList.add('store-badge-bounce');
            setTimeout(() => {
                badge.classList.remove('store-badge-bounce');
            }, 900);
        });
    }

    // =========================================================================
    // 1. Navegación interna con desplazamiento suave (smooth scroll)
    // =========================================================================
    const navButtons = document.querySelectorAll('.nav-btn, [data-target]');
    const mobileMenu = document.getElementById('mobile-menu');

    navButtons.forEach((btn) => {
        btn.addEventListener('click', (event) => {
            event.preventDefault();

            const targetId = btn.getAttribute('data-target');
            const isGetStarted = btn.id === 'desktop-cta-btn' || targetId === 'download';

            // Caso A: Fuera del Home (en cualquier subpágina como /terms, /blog/..., etc.)
            if (!isHomePage) {
                if (isGetStarted) {
                    // En laptop o cualquier vista, "Get Started" va a "/" limpio (sin #download)
                    window.location.href = '/';
                    return;
                }
                // Si es otro botón con ancla
                if (targetId) {
                    window.location.href = `/#${targetId}`;
                } else {
                    window.location.href = '/';
                }
                return;
            }

            // Caso B: Dentro del Home
            if (isGetStarted) {
                // Scroll fluido hacia la parte superior (hero / download)
                window.scrollTo({
                    top: 0,
                    behavior: 'smooth'
                });

                // Reacción visual con animación bounce y zoom en los botones de App Store y Google Play
                triggerStoreBadgesBounce();
                if (window.scrollY > 40) {
                    setTimeout(triggerStoreBadgesBounce, 420);
                }

                if (mobileMenu && !mobileMenu.classList.contains('hidden')) {
                    mobileMenu.classList.add('hidden');
                }
                return;
            }

            if (!targetId) return;

            const targetSection = document.getElementById(targetId);
            if (targetSection) {
                // Desplazamiento fluido hacia la sección destino
                targetSection.scrollIntoView({
                    behavior: 'smooth',
                    block: 'start'
                });

                // Si el menú móvil está abierto, cerrarlo automáticamente
                if (mobileMenu && !mobileMenu.classList.contains('hidden')) {
                    mobileMenu.classList.add('hidden');
                }
            }
        });
    });

    // =========================================================================
    // 2. Control del menú móvil, botón Resources (desktop/móvil) y tarjetas Tactile
    // =========================================================================
    const menuBtn = document.getElementById('mobile-menu-btn');
    if (menuBtn && mobileMenu) {
        menuBtn.addEventListener('click', () => {
            mobileMenu.classList.toggle('hidden');
        });
    }

    // Desktop Resources White TactileButton -> Toggle TactileCard Dropdown
    const desktopResContainer = document.getElementById('resources-dropdown-container');
    const desktopResBtn = document.getElementById('resources-menu-btn');
    const desktopResMenu = document.getElementById('resources-dropdown-menu');
    if (desktopResBtn && desktopResMenu && desktopResBtn.dataset.slabbyBound !== 'true') {
        desktopResBtn.dataset.slabbyBound = 'true';
        const desktopResChevron = desktopResBtn.querySelector('.fa-chevron-down');
        const setDesktopResourcesOpen = (open) => {
            desktopResMenu.classList.toggle('hidden', !open);
            desktopResMenu.style.display = open ? 'block' : 'none';
            desktopResBtn.setAttribute('aria-expanded', open.toString());
            if (desktopResChevron) {
                desktopResChevron.classList.toggle('rotate-180', open);
            }
        };

        setDesktopResourcesOpen(false);
        desktopResBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const isOpen = desktopResBtn.getAttribute('aria-expanded') === 'true';
            setDesktopResourcesOpen(!isOpen);
        });

        document.addEventListener('click', (e) => {
            if (desktopResContainer && !desktopResContainer.contains(e.target)) {
                setDesktopResourcesOpen(false);
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                setDesktopResourcesOpen(false);
            }
        });
    }

    // Mobile Resources White TactileButton -> Toggle TactileCard Stack
    const mobileResToggle = document.getElementById('mobile-resources-toggle');
    const mobileResMenu = document.getElementById('mobile-resources-menu');
    if (mobileResToggle && mobileResMenu) {
        const mobileResChevron = document.getElementById('mobile-resources-chevron') || mobileResToggle.querySelector('.fa-chevron-down');
        mobileResToggle.setAttribute('aria-expanded', 'false');
        mobileResToggle.addEventListener('click', () => {
            const isNowHidden = mobileResMenu.classList.toggle('hidden');
            mobileResToggle.setAttribute('aria-expanded', (!isNowHidden).toString());
            if (mobileResChevron) {
                mobileResChevron.classList.toggle('rotate-180', !isNowHidden);
            }
        });
    }

    // TactileCard physical click delay (~25ms after 65ms sink peak = 90ms) before navigation
    const tactileNavCards = document.querySelectorAll('a.slabby-tactile-card[data-tactile-nav="true"]');
    tactileNavCards.forEach((card) => {
        if (card.dataset.slabbyBound === 'true') return;
        card.dataset.slabbyBound = 'true';
        card.addEventListener('click', (e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            const href = card.getAttribute('href');
            const target = card.getAttribute('target');
            if (!href || target === '_blank' || card.classList.contains('is-locked')) return;
            e.preventDefault();
            card.classList.add('is-pressed');
            setTimeout(() => {
                card.classList.remove('is-pressed');
                window.location.href = href;
            }, 90);
        });
    });

    // =========================================================================
    // 3. Regla: "Board, Route y Gym" solo visibles en la pantalla Home
    // =========================================================================
    if (!isHomePage) {
        document.querySelectorAll('.home-only-nav, [data-home-only]').forEach((el) => el.remove());
    }

    // =========================================================================
    // 4. Animaciones de entrada Hero y Scroll Reveal en cascada
    // =========================================================================
    const heroElements = document.querySelectorAll('.hero-reveal');
    requestAnimationFrame(() => {
        setTimeout(() => {
            heroElements.forEach((el) => el.classList.add('is-visible'));
        }, 60);
    });

    const scrollSections = document.querySelectorAll('.scroll-reveal');
    if ('IntersectionObserver' in window) {
        const scrollObserver = new IntersectionObserver((entries, observer) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add('is-visible');
                    observer.unobserve(entry.target);
                }
            });
        }, {
            threshold: 0.15,
            rootMargin: '0px 0px -40px 0px'
        });

        scrollSections.forEach((section) => scrollObserver.observe(section));
    } else {
        scrollSections.forEach((section) => section.classList.add('is-visible'));
    }

    // =========================================================================
    // 5. Scroll Spy para la barra de navegación inferior en móviles (Solo Home)
    // =========================================================================
    const mobileBottomNav = document.getElementById('mobile-bottom-nav');
    if (mobileBottomNav) {
        const navItems = {
            features: document.getElementById('nav-item-features'),
            chests: document.getElementById('nav-item-chests'),
            boost: document.getElementById('nav-item-boost')
        };

        const trackedSections = [
            { id: 'features', el: document.getElementById('features') },
            { id: 'chests', el: document.getElementById('chests') },
            { id: 'boost', el: document.getElementById('boost') }
        ];

        function setActiveBottomNav(activeId) {
            Object.entries(navItems).forEach(([id, item]) => {
                if (!item) return;
                const textSpan = item.querySelector('span');
                if (id === activeId) {
                    item.classList.remove('text-[#374151]');
                    item.classList.add('text-[#4583E2]');
                    if (textSpan) {
                        textSpan.classList.remove('font-medium');
                        textSpan.classList.add('font-bold');
                    }
                } else {
                    item.classList.remove('text-[#4583E2]');
                    item.classList.add('text-[#374151]');
                    if (textSpan) {
                        textSpan.classList.remove('font-bold');
                        textSpan.classList.add('font-medium');
                    }
                }
            });
        }

        function updateScrollSpy() {
            const scrollPos = window.scrollY + window.innerHeight * 0.35;
            let activeId = null;

            trackedSections.forEach((sec) => {
                if (sec.el) {
                    const top = sec.el.offsetTop;
                    const height = sec.el.offsetHeight;
                    if (scrollPos >= top && scrollPos < top + height) {
                        activeId = sec.id;
                    }
                }
            });

            // Al llegar al final de la página resaltar la última sección (Gym)
            if ((window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 60)) {
                activeId = 'boost';
            }

            setActiveBottomNav(activeId);
        }

        window.addEventListener('scroll', updateScrollSpy, { passive: true });
        updateScrollSpy();
    }

    // =========================================================================
    // 7. Interactive 3D Flip Cards (Slabby Flashcards)
    // =========================================================================
    const flipCards = document.querySelectorAll('.slabby-card-container, .slabby-card-wrapper');
    flipCards.forEach((cardEl) => {
        if (cardEl.dataset.flipInit || cardEl.dataset.noFlip === 'true' || cardEl.classList.contains('slabby-card-static')) return;
        cardEl.dataset.flipInit = 'true';

        const toggleCard = (e) => {
            // Ignore click if user clicked audio button or link
            if (e.target.closest('a') || e.target.closest('button') || e.target.closest('.slabby-speaker-btn') || e.target.closest('.speaker-btn')) {
                return;
            }
            const inner = cardEl.querySelector('.slabby-card') || cardEl.querySelector('.slabby-card-inner');
            if (inner) {
                inner.classList.toggle('is-flipped');
            }
        };

        cardEl.addEventListener('click', toggleCard);
        cardEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleCard(e);
            }
        });
    });
});

window.playPronunciation = function(word, event) {
    if (event) {
        event.stopPropagation();
        event.preventDefault();
    }
    if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(word);
        utterance.lang = 'en-US';
        utterance.rate = 0.92;
        window.speechSynthesis.speak(utterance);
    }
};


