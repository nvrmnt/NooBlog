declare global {
    interface Window {
        PhotoSwipe: any;
        PhotoSwipeUI_Default: any
    }
}

interface PhotoSwipeItem {
    w: number;
    h: number;
    src: string;
    msrc: string;
    title?: string;
    el: HTMLElement;
}

class StackGallery {
    private galleryUID: number;
    private items: PhotoSwipeItem[] = [];

    constructor(container: HTMLElement, galleryUID = 1) {
        if (window.PhotoSwipe == undefined || window.PhotoSwipeUI_Default == undefined) {
            console.error("PhotoSwipe lib not loaded.");
            return;
        }

        this.galleryUID = galleryUID;

        StackGallery.createGallery(container);
        this.loadItems(container);
        this.bindClick();
    }

    private loadItems(container: HTMLElement) {
        this.items = [];

        const figures = container.querySelectorAll('figure.gallery-image');

        for (const el of figures) {
            const figcaption = el.querySelector('figcaption'),
                img = el.querySelector('img');

            if (!img) continue;

            let aux: PhotoSwipeItem = {
                w: parseInt(img.getAttribute('width') || '0') || img.naturalWidth || 1200,
                h: parseInt(img.getAttribute('height') || '0') || img.naturalHeight || 800,
                src: img.getAttribute('data-src') || img.src,
                msrc: img.getAttribute('data-thumb') || img.src,
                el: el
            }

            if (figcaption) {
                aux.title = figcaption.innerHTML;
            }

            this.items.push(aux);
        }
    }

    public static createGallery(container: HTMLElement) {
        /**
         * 把“独占一个段落的图片”包装成 figure.gallery-image：
         * - 单张图片独占一段：作为单图画廊；
         * - 多张图片连续排列（同一段落内用空格/换行分隔，或相邻段落之间有 <br>）：合并为一行图集。
         * 这样无论是否开启 hardWraps，连续插入的多张图片都能正常排成图集。
         */
        const images = Array.from(container.querySelectorAll('img.gallery-image')) as HTMLImageElement[];

        for (const img of images) {
            const paragraph = img.closest('p');
            if (!paragraph || !container.contains(paragraph)) continue;

            if (paragraph.textContent.trim() == '') {
                paragraph.classList.add('no-text');
            }

            if (!paragraph.classList.contains('no-text')) continue;

            const hasLink = img.parentElement.tagName == 'A';
            let el: HTMLElement = img;

            const figure = document.createElement('figure');
            figure.style.setProperty('flex-grow', img.getAttribute('data-flex-grow') || '1');
            // 适当缩小基准宽度，让两张以上的图片更容易排进同一行
            const rawBasis = parseFloat(img.getAttribute('data-flex-basis') || '0') || 180;
            figure.style.setProperty('flex-basis', Math.round(rawBasis * 0.78) + 'px');

            if (hasLink) {
                el = img.parentElement;
            }
            el.parentElement.insertBefore(figure, el);
            figure.appendChild(el);

            if (img.hasAttribute('alt') && (img.getAttribute('alt') || '').trim() !== '') {
                const figcaption = document.createElement('figcaption');
                figcaption.innerText = img.getAttribute('alt') || '';
                figure.appendChild(figcaption);
            }

            if (!hasLink) {
                figure.className = 'gallery-image';

                const a = document.createElement('a');
                a.href = img.currentSrc || img.src;
                a.setAttribute('target', '_blank');
                a.setAttribute('rel', 'noopener');
                img.parentNode.insertBefore(a, img);
                a.appendChild(img);
            } else {
                figure.className = 'gallery-image';
            }
        }

        const figures = Array.from(container.querySelectorAll('figure.gallery-image')) as HTMLElement[];
        let currentGallery: HTMLElement[] = [];

        const flush = () => {
            if (currentGallery.length > 0) {
                StackGallery.wrap(currentGallery);
                currentGallery = [];
            }
        };

        for (const figure of figures) {
            if (!currentGallery.length) {
                currentGallery = [figure];
            } else if (StackGallery.areAdjacent(currentGallery[currentGallery.length - 1], figure)) {
                currentGallery.push(figure);
            } else {
                flush();
                currentGallery = [figure];
            }
        }
        flush();
    }

    private static areAdjacent(a: Node, b: Node): boolean {
        let node: Node | null = a.nextSibling;
        while (node) {
            if (node === b) return true;
            if (node.nodeType === 3 && (node.textContent || '').trim() === '') {
                node = node.nextSibling;
                continue;
            }
            if (node.nodeType === 1 && (node as Element).tagName === 'BR') {
                node = node.nextSibling;
                continue;
            }
            return false;
        }
        return false;
    }

    public static wrap(figures: HTMLElement[]) {
        const galleryContainer = document.createElement('div');
        galleryContainer.className = 'gallery';
        galleryContainer.setAttribute('data-count', String(figures.length));

        const parentNode = figures[0].parentNode,
            first = figures[0];

        parentNode.insertBefore(galleryContainer, first)

        for (const figure of figures) {
            galleryContainer.appendChild(figure);
        }
    }

    public open(index: number) {
        const pswp = document.querySelector('.pswp') as HTMLDivElement;
        if (!pswp) return;

        const items = this.items.map((item) => {
            const img = item.el.querySelector('img');
            return {
                ...item,
                src: img ? (img.getAttribute('data-zoom-src') || img.currentSrc || img.src) : item.src
            };
        });

        const ps = new window.PhotoSwipe(pswp, window.PhotoSwipeUI_Default, items, {
            index: index,
            galleryUID: this.galleryUID,
            bgOpacity: 0.92,
            getThumbBoundsFn: (index) => {
                const thumbnail = this.items[index].el.getElementsByTagName('img')[0],
                    pageYScroll = window.pageYOffset || document.documentElement.scrollTop,
                    rect = thumbnail.getBoundingClientRect();

                return { x: rect.left, y: rect.top + pageYScroll, w: rect.width };
            }
        });

        ps.init();
    }

    private bindClick() {
        for (const [index, item] of this.items.entries()) {
            const a = item.el.querySelector('a');
            if (!a) continue;

            a.addEventListener('click', (e) => {
                e.preventDefault();
                this.open(index);
            })
        }
    }
}

export default StackGallery;
