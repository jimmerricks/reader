
const MAX_VELOCITY = 500;
const SENSITIVITY = 3;
const MARGIN = 25;
// A finger rarely gets past the screen edge, so the band above and below is wider
// and faster. Sideways it stays narrow: on a zoomed page, lines often end near
// the screen edge, and a drag to a line end mustn't scroll the page under it
const TOUCH_MARGIN_X = 12;
const TOUCH_MARGIN_Y = 48;
const TOUCH_SENSITIVITY = 8;

export class AutoScroll {
	constructor({ container }) {
		this._enabled = true;
		this._container = container;
		this._scrollVector = [0, 0];
		let previousTimeStamp;
		let deltaX = 0;
		let deltaY = 0;
		let scroll = (timestamp) => {
			if (previousTimeStamp) {
				let deltaTime = timestamp - previousTimeStamp;
				// scrollLeft
				if (this._scrollVector[0] !== 0) {
					deltaY += deltaTime / 1000 * this._scrollVector[0];
					let y = Math.floor(deltaY);
					deltaY -= y;
					container.scrollLeft += y;
				}
				// scrollTop
				if (this._scrollVector[1] !== 0) {
					deltaX += deltaTime / 1000 * this._scrollVector[1];
					let x = Math.floor(deltaX);
					deltaX -= x;
					container.scrollTop += x;
				}
			}
			previousTimeStamp = timestamp;
			container.ownerDocument.defaultView.requestAnimationFrame(scroll);
		};
		container.ownerDocument.defaultView.requestAnimationFrame(scroll);


		container.ownerDocument.defaultView.addEventListener('mousemove', this._handleMouseMove.bind(this));
		container.ownerDocument.defaultView.addEventListener('mouseup', () => this.disable.bind(this));

	}

	_handleMouseMove(event) {
		if (event.buttons !== 1) {
			this.disable();
			return;
		}
		this._track(event.clientX, event.clientY, MARGIN, MARGIN, SENSITIVITY);
	}

	// Touch drags fire no mousemove: their handlers pass the finger's client
	// position here
	trackTouch(clientX, clientY) {
		this._track(clientX, clientY, TOUCH_MARGIN_X, TOUCH_MARGIN_Y, TOUCH_SENSITIVITY);
	}

	_track(clientX, clientY, marginX, marginY, sensitivity) {
		if (!this._enabled) {
			return;
		}
		let rect = this._container.getBoundingClientRect();
		rect = [rect.left, rect.top, rect.right, rect.bottom];
		rect = [
			rect[0] + marginX,
			rect[1] + marginY,
			rect[2] - marginX,
			rect[3] - marginY
		];

		let p = [clientX, clientY];

		// Get absolute distance to rect
		var dx = Math.max(rect[0] - p[0], 0, p[0] - rect[2]);
		var dy = Math.max(rect[1] - p[1], 0, p[1] - rect[3]);

		dx *= sensitivity;
		dy *= sensitivity;

		if (dx > MAX_VELOCITY) {
			dx = MAX_VELOCITY;
		}

		if (dy > MAX_VELOCITY) {
			dy = MAX_VELOCITY;
		}

		// Return direction sign
		if (p[0] < rect[0]) {
			dx *= -1;
		}
		if (p[1] < rect[1]) {
			dy *= -1;
		}

		this._scrollVector = [dx, dy];
	}

	enable() {
		this._enabled = true;
	}

	disable() {
		this._enabled = false;
		this._scrollVector = [0, 0];
	}
}
