export class Engine {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        EngineFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_engine_free(ptr, 0);
    }
    /**
     * @param {number} id
     * @returns {boolean}
     */
    alive(id) {
        const ret = wasm.engine_alive(this.__wbg_ptr, id);
        return ret !== 0;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} filter
     * @returns {Uint32Array}
     */
    at_point(x, y, filter) {
        const ret = wasm.engine_at_point(this.__wbg_ptr, x, y, filter);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} kind
     * @param {number} action
     * @param {number} a
     * @param {number} b2
     */
    beh_call(id, kind, action, a, b2) {
        wasm.engine_beh_call(this.__wbg_ptr, id, kind, action, a, b2);
    }
    /**
     * @param {number} id
     * @param {number} kind
     * @param {number} idx
     * @returns {number}
     */
    beh_get(id, kind, idx) {
        const ret = wasm.engine_beh_get(this.__wbg_ptr, id, kind, idx);
        return ret;
    }
    /**
     * @param {number} id
     * @param {number} kind
     * @returns {boolean}
     */
    beh_has(id, kind) {
        const ret = wasm.engine_beh_has(this.__wbg_ptr, id, kind);
        return ret !== 0;
    }
    /**
     * @param {number} id
     * @param {Float32Array | number[]} pts
     */
    beh_path(id, pts) {
        const val2 = +id;
        const ptr0 = passArrayF32ToWasm0(pts, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.engine_beh_path(this.__wbg_ptr, val2, ptr0, len0);
    }
    /**
     * @param {number} id
     * @param {number} kind
     * @param {number} idx
     * @param {number} v
     */
    beh_set(id, kind, idx, v) {
        wasm.engine_beh_set(this.__wbg_ptr, id, kind, idx, v);
    }
    /**
     * @param {number} id
     * @param {number} lerp
     */
    cam_follow(id, lerp) {
        wasm.engine_cam_follow(this.__wbg_ptr, id, lerp);
    }
    /**
     * @param {number} p
     * @returns {number}
     */
    cam_get(p) {
        const ret = wasm.engine_cam_get(this.__wbg_ptr, p);
        return ret;
    }
    /**
     * @param {number} p
     * @param {number} v
     */
    cam_set(p, v) {
        wasm.engine_cam_set(this.__wbg_ptr, p, v);
    }
    /**
     * @param {number} mag
     * @param {number} dur
     */
    cam_shake(mag, dur) {
        wasm.engine_cam_shake(this.__wbg_ptr, mag, dur);
    }
    /**
     * @param {number} dt
     */
    cam_update(dt) {
        wasm.engine_cam_update(this.__wbg_ptr, dt);
    }
    clear() {
        wasm.engine_clear(this.__wbg_ptr);
    }
    /**
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @returns {boolean}
     */
    contains_point(id, x, y) {
        const ret = wasm.engine_contains_point(this.__wbg_ptr, id, x, y);
        return ret !== 0;
    }
    /**
     * @returns {number}
     */
    count() {
        const ret = wasm.engine_count(this.__wbg_ptr);
        return ret >>> 0;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @returns {Float32Array}
     */
    css_to_screen(x, y) {
        const ret = wasm.engine_css_to_screen(this.__wbg_ptr, x, y);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} t
     */
    delete_texture(t) {
        wasm.engine_delete_texture(this.__wbg_ptr, t);
    }
    /**
     * @param {number} id
     */
    destroy(id) {
        wasm.engine_destroy(this.__wbg_ptr, id);
    }
    /**
     * @param {number} kind
     * @param {number} layer
     * @param {number} x
     * @param {number} y
     * @param {number} w
     * @param {number} h
     * @param {number} angle
     * @param {number} color
     * @param {number} alpha
     * @param {number} thick
     * @param {number} tex
     */
    draw(kind, layer, x, y, w, h, angle, color, alpha, thick, tex) {
        wasm.engine_draw(this.__wbg_ptr, kind, layer, x, y, w, h, angle, color, alpha, thick, tex);
    }
    /**
     * @returns {Uint32Array}
     */
    events() {
        const ret = wasm.engine_events(this.__wbg_ptr);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} x1
     * @param {number} y1
     * @param {number} x2
     * @param {number} y2
     * @param {number} cell
     * @returns {Float32Array}
     */
    find_path(x1, y1, x2, y2, cell) {
        const ret = wasm.engine_find_path(this.__wbg_ptr, x1, y1, x2, y2, cell);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} x
     * @param {number} y
     * @param {number} cell
     * @returns {Float32Array}
     */
    find_path_for(id, x, y, cell) {
        const ret = wasm.engine_find_path_for(this.__wbg_ptr, id, x, y, cell);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} interval
     * @param {number} duration
     */
    flash(id, interval, duration) {
        wasm.engine_flash(this.__wbg_ptr, id, interval, duration);
    }
    /**
     * @param {number} id
     * @param {number} p
     * @returns {number}
     */
    get(id, p) {
        const ret = wasm.engine_get(this.__wbg_ptr, id, p);
        return ret;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} r
     * @param {number} filter
     * @returns {Uint32Array}
     */
    in_circle(x, y, r, filter) {
        const ret = wasm.engine_in_circle(this.__wbg_ptr, x, y, r, filter);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} x0
     * @param {number} y0
     * @param {number} x1
     * @param {number} y1
     * @param {number} filter
     * @returns {Uint32Array}
     */
    in_rect(x0, y0, x1, y1, filter) {
        const ret = wasm.engine_in_rect(this.__wbg_ptr, x0, y0, x1, y1, filter);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @returns {number}
     */
    inst_type(id) {
        const ret = wasm.engine_inst_type(this.__wbg_ptr, id);
        return ret >>> 0;
    }
    /**
     * @param {number} a
     * @param {number} b2
     * @param {number} ax
     * @param {number} ay
     * @param {number} bx
     * @param {number} by
     * @param {number} len
     * @param {boolean} rope
     * @returns {number}
     */
    joint_distance(a, b2, ax, ay, bx, by, len, rope) {
        const ret = wasm.engine_joint_distance(this.__wbg_ptr, a, b2, ax, ay, bx, by, len, rope);
        return ret >>> 0;
    }
    /**
     * @param {number} j
     */
    joint_remove(j) {
        wasm.engine_joint_remove(this.__wbg_ptr, j);
    }
    /**
     * @param {number} a
     * @param {number} b2
     * @param {number} x
     * @param {number} y
     * @returns {number}
     */
    joint_revolute(a, b2, x, y) {
        const ret = wasm.engine_joint_revolute(this.__wbg_ptr, a, b2, x, y);
        return ret >>> 0;
    }
    /**
     * Restore both local attachment points when the bodies have been moved in the editor.
     * @param {number} a
     * @param {number} b
     * @param {number} ax
     * @param {number} ay
     * @param {number} bx
     * @param {number} by
     * @returns {number}
     */
    joint_revolute_anchors(a, b, ax, ay, bx, by) {
        const ret = wasm.engine_joint_revolute_anchors(this.__wbg_ptr, a, b, ax, ay, bx, by);
        return ret >>> 0;
    }
    /**
     * @param {number} px
     * @param {number} py
     * @param {number} zoom_rate
     * @param {boolean} visible
     * @param {number} opacity
     * @returns {number}
     */
    layer_add(px, py, zoom_rate, visible, opacity) {
        const ret = wasm.engine_layer_add(this.__wbg_ptr, px, py, zoom_rate, visible, opacity);
        return ret >>> 0;
    }
    /**
     * @param {number} l
     * @param {number} prop
     * @returns {number}
     */
    layer_get(l, prop) {
        const ret = wasm.engine_layer_get(this.__wbg_ptr, l, prop);
        return ret;
    }
    /**
     * @param {number} l
     * @param {number} prop
     * @param {number} v
     */
    layer_set(l, prop, v) {
        wasm.engine_layer_set(this.__wbg_ptr, l, prop, v);
    }
    layers_reset() {
        wasm.engine_layers_reset(this.__wbg_ptr);
    }
    /**
     * @returns {number}
     */
    layout_h() {
        const ret = wasm.engine_layout_h(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    layout_w() {
        const ret = wasm.engine_layout_w(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {HTMLImageElement} img
     * @returns {number}
     */
    load_texture(img) {
        const ret = wasm.engine_load_texture(this.__wbg_ptr, img);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        return ret[0] >>> 0;
    }
    /**
     * @param {number} btn
     * @param {boolean} down
     */
    mouse_btn(btn, down) {
        wasm.engine_mouse_btn(this.__wbg_ptr, btn, down);
    }
    /**
     * @returns {Float32Array}
     */
    mouse_screen() {
        const ret = wasm.engine_mouse_screen(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {HTMLCanvasElement} canvas
     * @param {boolean} pixel_art
     */
    constructor(canvas, pixel_art) {
        const ret = wasm.engine_new(canvas, pixel_art);
        if (ret[2]) {
            throw takeFromExternrefTable0(ret[1]);
        }
        this.__wbg_ptr = ret[0];
        EngineFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {number} id
     * @param {number} filter
     * @param {number} dx
     * @param {number} dy
     * @returns {Uint32Array}
     */
    overlapping(id, filter, dx, dy) {
        const ret = wasm.engine_overlapping(this.__wbg_ptr, id, filter, dx, dy);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} a
     * @param {number} b2
     * @returns {boolean}
     */
    overlaps(a, b2) {
        const ret = wasm.engine_overlaps(this.__wbg_ptr, a, b2);
        return ret !== 0;
    }
    /**
     * @param {number} id
     * @param {number} n
     */
    part_burst(id, n) {
        wasm.engine_part_burst(this.__wbg_ptr, id, n);
    }
    /**
     * @param {number} id
     * @param {number} idx
     * @returns {number}
     */
    part_get(id, idx) {
        const ret = wasm.engine_part_get(this.__wbg_ptr, id, idx);
        return ret;
    }
    /**
     * @param {number} id
     * @param {number} idx
     * @param {number} v
     */
    part_set(id, idx, v) {
        wasm.engine_part_set(this.__wbg_ptr, id, idx, v);
    }
    path_refresh() {
        wasm.engine_path_refresh(this.__wbg_ptr);
    }
    /**
     * All visible instances under a css-pixel point, top-most first.
     * @param {number} css_x
     * @param {number} css_y
     * @returns {Uint32Array}
     */
    pick(css_x, css_y) {
        const ret = wasm.engine_pick(this.__wbg_ptr, css_x, css_y);
        var v1 = getArrayU32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} target
     * @param {boolean} rotate
     * @param {boolean} destroy_with
     */
    pin(id, target, rotate, destroy_with) {
        wasm.engine_pin(this.__wbg_ptr, id, target, rotate, destroy_with);
    }
    /**
     * @param {number} id
     * @param {number} anim
     * @param {number} from_frame
     */
    play(id, anim, from_frame) {
        wasm.engine_play(this.__wbg_ptr, id, anim, from_frame);
    }
    /**
     * [hit, x, y, nx, ny, id, distance]
     * @param {number} x1
     * @param {number} y1
     * @param {number} x2
     * @param {number} y2
     * @param {number} filter
     * @returns {Float64Array}
     */
    raycast(x1, y1, x2, y2, filter) {
        const ret = wasm.engine_raycast(this.__wbg_ptr, x1, y1, x2, y2, filter);
        var v1 = getArrayF64FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 8, 8);
        return v1;
    }
    render() {
        wasm.engine_render(this.__wbg_ptr);
    }
    /**
     * @param {number} css_w
     * @param {number} css_h
     * @param {number} dpr
     */
    resize(css_w, css_h, dpr) {
        wasm.engine_resize(this.__wbg_ptr, css_w, css_h, dpr);
    }
    /**
     * Logical screen coords -> css px relative to the canvas.
     * @param {number} x
     * @param {number} y
     * @returns {Float32Array}
     */
    screen_to_css(x, y) {
        const ret = wasm.engine_screen_to_css(this.__wbg_ptr, x, y);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} layer
     * @returns {Float32Array}
     */
    screen_to_world(x, y, layer) {
        const ret = wasm.engine_screen_to_world(this.__wbg_ptr, x, y, layer);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} p
     * @param {number} v
     */
    set(id, p, v) {
        wasm.engine_set(this.__wbg_ptr, id, p, v);
    }
    /**
     * @param {number} color
     */
    set_bg(color) {
        wasm.engine_set_bg(this.__wbg_ptr, color);
    }
    /**
     * Clip rect in world coords of the instance's layer. Pass x1 < x0 to remove
     * (a zero-size rect is a valid clip that hides everything).
     * @param {number} id
     * @param {number} x0
     * @param {number} y0
     * @param {number} x1
     * @param {number} y1
     */
    set_clip(id, x0, y0, x1, y1) {
        wasm.engine_set_clip(this.__wbg_ptr, id, x0, y0, x1, y1);
    }
    /**
     * @param {number} bits
     */
    set_controls(bits) {
        wasm.engine_set_controls(this.__wbg_ptr, bits);
    }
    /**
     * @param {boolean} on
     */
    set_debug(on) {
        wasm.engine_set_debug(this.__wbg_ptr, on);
    }
    /**
     * @param {number} x
     * @param {number} y
     */
    set_gravity(x, y) {
        wasm.engine_set_gravity(this.__wbg_ptr, x, y);
    }
    /**
     * @param {number} w
     * @param {number} h
     */
    set_layout(w, h) {
        wasm.engine_set_layout(this.__wbg_ptr, w, h);
    }
    /**
     * Mask an instance by the shape (opaque pixels) of another instance. 0 removes the mask.
     * @param {number} id
     * @param {number} mask
     */
    set_mask(id, mask) {
        wasm.engine_set_mask(this.__wbg_ptr, id, mask);
    }
    /**
     * Replace the instance's triangle mesh: data = [x, y, u, v] × 3 per triangle (local space).
     * @param {number} id
     * @param {number} tex
     * @param {Float32Array | number[]} data
     */
    set_mesh(id, tex, data) {
        const val2 = +id;
        const val3 = +tex;
        const ptr0 = passArrayF32ToWasm0(data, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.engine_set_mesh(this.__wbg_ptr, val2, val3, ptr0, len0);
    }
    /**
     * @param {number} css_x
     * @param {number} css_y
     */
    set_mouse(css_x, css_y) {
        wasm.engine_set_mouse(this.__wbg_ptr, css_x, css_y);
    }
    /**
     * @param {number} mode
     * @param {number} w
     * @param {number} h
     */
    set_scale_mode(mode, w, h) {
        wasm.engine_set_scale_mode(this.__wbg_ptr, mode, w, h);
    }
    /**
     * Nine-slice borders (source pixels) and border scale. All zeros disable it.
     * @param {number} id
     * @param {number} l
     * @param {number} t
     * @param {number} r
     * @param {number} b2
     * @param {number} scale
     */
    set_slice(id, l, t, r, b2, scale) {
        wasm.engine_set_slice(this.__wbg_ptr, id, l, t, r, b2, scale);
    }
    /**
     * @param {number} id
     * @param {string} s
     */
    set_text(id, s) {
        const val2 = +id;
        const ptr0 = passStringToWasm0(s, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.engine_set_text(this.__wbg_ptr, val2, ptr0, len0);
    }
    /**
     * which: 0 font family, 1 color, 2 outline color
     * @param {number} id
     * @param {number} which
     * @param {string} s
     */
    set_text_style(id, which, s) {
        const val2 = +id;
        const val3 = +which;
        const ptr0 = passStringToWasm0(s, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.engine_set_text_style(this.__wbg_ptr, val2, val3, ptr0, len0);
    }
    /**
     * @param {number} id
     * @param {number} c
     * @param {number} r
     * @param {number} v
     */
    set_tile(id, c, r, v) {
        wasm.engine_set_tile(this.__wbg_ptr, id, c, r, v);
    }
    /**
     * Opacity of occluders (walls, roofs) while they cover an x-ray object.
     * @param {number} a
     */
    set_xray_alpha(a) {
        wasm.engine_set_xray_alpha(this.__wbg_ptr, a);
    }
    /**
     * @param {number} id
     * @returns {Float32Array}
     */
    slice(id) {
        const ret = wasm.engine_slice(this.__wbg_ptr, id);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} t
     * @param {number} x
     * @param {number} y
     * @param {number} layer
     * @returns {number}
     */
    spawn(t, x, y, layer) {
        const ret = wasm.engine_spawn(this.__wbg_ptr, t, x, y, layer);
        return ret >>> 0;
    }
    /**
     * @returns {Float32Array}
     */
    stats() {
        const ret = wasm.engine_stats(this.__wbg_ptr);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * Move pinned instances to their targets now (call after scripts moved things, before render).
     */
    sync_pins() {
        wasm.engine_sync_pins(this.__wbg_ptr);
    }
    /**
     * @param {number} id
     * @returns {string}
     */
    text(id) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_text(this.__wbg_ptr, id);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} id
     * @param {number} which
     * @returns {string}
     */
    text_style(id, which) {
        let deferred1_0;
        let deferred1_1;
        try {
            const ret = wasm.engine_text_style(this.__wbg_ptr, id, which);
            deferred1_0 = ret[0];
            deferred1_1 = ret[1];
            return getStringFromWasm0(ret[0], ret[1]);
        } finally {
            wasm.__wbindgen_free(deferred1_0, deferred1_1, 1);
        }
    }
    /**
     * @param {number} t
     * @returns {number}
     */
    texture_h(t) {
        const ret = wasm.engine_texture_h(this.__wbg_ptr, t);
        return ret;
    }
    /**
     * @param {number} t
     * @returns {number}
     */
    texture_w(t) {
        const ret = wasm.engine_texture_w(this.__wbg_ptr, t);
        return ret;
    }
    /**
     * @param {number} id
     * @param {number} c
     * @param {number} r
     * @returns {number}
     */
    tile(id, c, r) {
        const ret = wasm.engine_tile(this.__wbg_ptr, id, c, r);
        return ret;
    }
    /**
     * @param {number} id
     * @returns {Int32Array}
     */
    tiles_data(id) {
        const ret = wasm.engine_tiles_data(this.__wbg_ptr, id);
        var v1 = getArrayI32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @param {number} id
     * @param {number} cols
     * @param {number} rows
     * @param {Int32Array | number[]} data
     */
    tiles_load(id, cols, rows, data) {
        const val2 = +id;
        const val3 = +cols;
        const val4 = +rows;
        const ptr0 = passArray32ToWasm0(data, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.engine_tiles_load(this.__wbg_ptr, val2, val3, val4, ptr0, len0);
    }
    /**
     * @param {number} t
     * @param {number} speed
     * @param {boolean} looping
     * @returns {number}
     */
    type_anim(t, speed, looping) {
        const ret = wasm.engine_type_anim(this.__wbg_ptr, t, speed, looping);
        return ret >>> 0;
    }
    /**
     * @param {number} t
     * @param {number} kind
     * @returns {number}
     */
    type_beh(t, kind) {
        const ret = wasm.engine_type_beh(this.__wbg_ptr, t, kind);
        return ret >>> 0;
    }
    /**
     * @param {number} t
     * @param {number} bi
     * @param {boolean} on
     */
    type_beh_on(t, bi, on) {
        wasm.engine_type_beh_on(this.__wbg_ptr, t, bi, on);
    }
    /**
     * @param {number} t
     * @param {number} bi
     * @param {number} idx
     * @param {number} v
     */
    type_beh_set(t, bi, idx, v) {
        wasm.engine_type_beh_set(this.__wbg_ptr, t, bi, idx, v);
    }
    /**
     * @param {number} t
     * @param {number} anim
     * @param {number} tex
     * @param {number} sx
     * @param {number} sy
     * @param {number} sw
     * @param {number} sh
     */
    type_frame(t, anim, tex, sx, sy, sw, sh) {
        wasm.engine_type_frame(this.__wbg_ptr, t, anim, tex, sx, sy, sw, sh);
    }
    /**
     * @param {number} kind
     * @returns {number}
     */
    type_new(kind) {
        const ret = wasm.engine_type_new(this.__wbg_ptr, kind);
        return ret >>> 0;
    }
    /**
     * @param {number} t
     * @param {number} idx
     * @param {number} v
     */
    type_part(t, idx, v) {
        wasm.engine_type_part(this.__wbg_ptr, t, idx, v);
    }
    /**
     * @param {number} t
     * @param {number} prop
     * @param {number} v
     */
    type_set(t, prop, v) {
        wasm.engine_type_set(this.__wbg_ptr, t, prop, v);
    }
    /**
     * @param {number} t
     * @param {number} tile
     * @param {boolean} solid
     */
    type_tile_solid(t, tile, solid) {
        wasm.engine_type_tile_solid(this.__wbg_ptr, t, tile, solid);
    }
    /**
     * @param {number} id
     */
    unpin(id) {
        wasm.engine_unpin(this.__wbg_ptr, id);
    }
    /**
     * @param {number} dt
     */
    update(dt) {
        wasm.engine_update(this.__wbg_ptr, dt);
    }
    /**
     * @returns {number}
     */
    view_h() {
        const ret = wasm.engine_view_h(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    view_w() {
        const ret = wasm.engine_view_w(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} layer
     * @returns {Float32Array}
     */
    world_to_screen(x, y, layer) {
        const ret = wasm.engine_world_to_screen(this.__wbg_ptr, x, y, layer);
        var v1 = getArrayF32FromWasm0(ret[0], ret[1]).slice();
        wasm.__wbindgen_free(ret[0], ret[1] * 4, 4);
        return v1;
    }
    /**
     * @returns {number}
     */
    xray_alpha() {
        const ret = wasm.engine_xray_alpha(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} id
     */
    z_bottom(id) {
        wasm.engine_z_bottom(this.__wbg_ptr, id);
    }
    /**
     * @param {number} id
     */
    z_top(id) {
        wasm.engine_z_top(this.__wbg_ptr, id);
    }
}
if (Symbol.dispose) Engine.prototype[Symbol.dispose] = Engine.prototype.free;
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_boolean_get_4f1baf9a00be3c74: function(arg0) {
            const v = arg0;
            const ret = typeof(v) === 'boolean' ? v : undefined;
            return isLikeNone(ret) ? 0xFFFFFF : ret ? 1 : 0;
        },
        __wbg___wbindgen_is_undefined_be5b34249ff1fc15: function(arg0) {
            const ret = arg0 === undefined;
            return ret;
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbg_attachShader_3ed301cc92db59f6: function(arg0, arg1, arg2) {
            arg0.attachShader(arg1, arg2);
        },
        __wbg_bindBuffer_cbc9075f76fffa51: function(arg0, arg1, arg2) {
            arg0.bindBuffer(arg1 >>> 0, arg2);
        },
        __wbg_bindTexture_a23350e1b573ddfd: function(arg0, arg1, arg2) {
            arg0.bindTexture(arg1 >>> 0, arg2);
        },
        __wbg_bindVertexArray_cc64c48bf67ab8d4: function(arg0, arg1) {
            arg0.bindVertexArray(arg1);
        },
        __wbg_blendFunc_378a3be8ab6cb7d0: function(arg0, arg1, arg2) {
            arg0.blendFunc(arg1 >>> 0, arg2 >>> 0);
        },
        __wbg_bufferData_41b591a9f2d502ad: function(arg0, arg1, arg2, arg3) {
            arg0.bufferData(arg1 >>> 0, arg2, arg3 >>> 0);
        },
        __wbg_bufferData_9eb9c4c5053ac480: function(arg0, arg1, arg2, arg3) {
            arg0.bufferData(arg1 >>> 0, arg2, arg3 >>> 0);
        },
        __wbg_bufferSubData_8acfdcd4b9f7edeb: function(arg0, arg1, arg2, arg3) {
            arg0.bufferSubData(arg1 >>> 0, arg2, arg3);
        },
        __wbg_clearColor_195b5a731bca5836: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.clearColor(arg1, arg2, arg3, arg4);
        },
        __wbg_clearStencil_29f687031586f5e6: function(arg0, arg1) {
            arg0.clearStencil(arg1);
        },
        __wbg_clear_ccb3d618da90fea3: function(arg0, arg1) {
            arg0.clear(arg1 >>> 0);
        },
        __wbg_colorMask_24c1b6c3ec53f8c8: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.colorMask(arg1 !== 0, arg2 !== 0, arg3 !== 0, arg4 !== 0);
        },
        __wbg_compileShader_11eb6754e9b15970: function(arg0, arg1) {
            arg0.compileShader(arg1);
        },
        __wbg_createBuffer_2c27ad5f899d418d: function(arg0) {
            const ret = arg0.createBuffer();
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_createElement_de4a31ed2fb252be: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.createElement(getStringFromWasm0(arg1, arg2));
            return ret;
        }, arguments); },
        __wbg_createProgram_ea784724f6f0074f: function(arg0) {
            const ret = arg0.createProgram();
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_createShader_9754a1e4ef374e84: function(arg0, arg1) {
            const ret = arg0.createShader(arg1 >>> 0);
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_createTexture_3287f26407473071: function(arg0) {
            const ret = arg0.createTexture();
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_createVertexArray_1293d2ffa8346be2: function(arg0) {
            const ret = arg0.createVertexArray();
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_deleteTexture_1653a9994a44215e: function(arg0, arg1) {
            arg0.deleteTexture(arg1);
        },
        __wbg_disable_8a9e81e6d64d046b: function(arg0, arg1) {
            arg0.disable(arg1 >>> 0);
        },
        __wbg_document_3b5c3071b43e97ee: function(arg0) {
            const ret = arg0.document;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_drawElements_d76df94ac144b73b: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.drawElements(arg1 >>> 0, arg2, arg3 >>> 0, arg4);
        },
        __wbg_enableVertexAttribArray_eeecc6185af24227: function(arg0, arg1) {
            arg0.enableVertexAttribArray(arg1 >>> 0);
        },
        __wbg_enable_e955d456ef6b93f7: function(arg0, arg1) {
            arg0.enable(arg1 >>> 0);
        },
        __wbg_fillText_89d353a9ad9f4a1a: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4) {
            arg0.fillText(getStringFromWasm0(arg1, arg2), arg3, arg4);
        }, arguments); },
        __wbg_getContext_9d32151c28a36ed6: function() { return handleError(function (arg0, arg1, arg2, arg3) {
            const ret = arg0.getContext(getStringFromWasm0(arg1, arg2), arg3);
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        }, arguments); },
        __wbg_getContext_d93f904b714852ae: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.getContext(getStringFromWasm0(arg1, arg2));
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        }, arguments); },
        __wbg_getProgramInfoLog_01799fd7b07b7f3c: function(arg0, arg1, arg2) {
            const ret = arg1.getProgramInfoLog(arg2);
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
        },
        __wbg_getProgramParameter_1e7562e7d66170c3: function(arg0, arg1, arg2) {
            const ret = arg0.getProgramParameter(arg1, arg2 >>> 0);
            return ret;
        },
        __wbg_getShaderInfoLog_3cfe5b3e097d0f2d: function(arg0, arg1, arg2) {
            const ret = arg1.getShaderInfoLog(arg2);
            var ptr1 = isLikeNone(ret) ? 0 : passStringToWasm0(ret, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
            var len1 = WASM_VECTOR_LEN;
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 1, len1, true);
            getDataViewMemory0().setInt32((arg0 >>> 0) + 4 * 0, ptr1, true);
        },
        __wbg_getShaderParameter_fc64069fbc010d19: function(arg0, arg1, arg2) {
            const ret = arg0.getShaderParameter(arg1, arg2 >>> 0);
            return ret;
        },
        __wbg_getUniformLocation_6352e0669c8f5393: function(arg0, arg1, arg2, arg3) {
            const ret = arg0.getUniformLocation(arg1, getStringFromWasm0(arg2, arg3));
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_height_ac6f1c3f49c13fe2: function(arg0) {
            const ret = arg0.height;
            return ret;
        },
        __wbg_instanceof_CanvasRenderingContext2d_72a60be8aaadecab: function(arg0) {
            let result;
            try {
                result = arg0 instanceof CanvasRenderingContext2D;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_instanceof_HtmlCanvasElement_89f280683e987b9e: function(arg0) {
            let result;
            try {
                result = arg0 instanceof HTMLCanvasElement;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_instanceof_WebGl2RenderingContext_de6feb460369d6c6: function(arg0) {
            let result;
            try {
                result = arg0 instanceof WebGL2RenderingContext;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_instanceof_Window_5cf453f5639aa1a2: function(arg0) {
            let result;
            try {
                result = arg0 instanceof Window;
            } catch (_) {
                result = false;
            }
            const ret = result;
            return ret;
        },
        __wbg_linkProgram_99848b73f1ebab5f: function(arg0, arg1) {
            arg0.linkProgram(arg1);
        },
        __wbg_measureText_d831259b682a3f7d: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = arg0.measureText(getStringFromWasm0(arg1, arg2));
            return ret;
        }, arguments); },
        __wbg_naturalHeight_fb7d27a9642e796c: function(arg0) {
            const ret = arg0.naturalHeight;
            return ret;
        },
        __wbg_naturalWidth_c3b5a9ac32cd185e: function(arg0) {
            const ret = arg0.naturalWidth;
            return ret;
        },
        __wbg_new_cd4348290afae586: function() {
            const ret = new Object();
            return ret;
        },
        __wbg_pixelStorei_6dd56b4da047c480: function(arg0, arg1, arg2) {
            arg0.pixelStorei(arg1 >>> 0, arg2);
        },
        __wbg_scissor_17956d9d23dfe025: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.scissor(arg1, arg2, arg3, arg4);
        },
        __wbg_setTransform_ee8f5d076fcdec0f: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
            arg0.setTransform(arg1, arg2, arg3, arg4, arg5, arg6);
        }, arguments); },
        __wbg_set_2793479888329cb6: function() { return handleError(function (arg0, arg1, arg2) {
            const ret = Reflect.set(arg0, arg1, arg2);
            return ret;
        }, arguments); },
        __wbg_set_fillStyle_95fde67582a9c695: function(arg0, arg1, arg2) {
            arg0.fillStyle = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_font_aa0c0c514c73a5fa: function(arg0, arg1, arg2) {
            arg0.font = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_height_ae0610d318c3428c: function(arg0, arg1) {
            arg0.height = arg1 >>> 0;
        },
        __wbg_set_lineJoin_c9ff5021d8b8197a: function(arg0, arg1, arg2) {
            arg0.lineJoin = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_lineWidth_12f039d09cd36dad: function(arg0, arg1) {
            arg0.lineWidth = arg1;
        },
        __wbg_set_strokeStyle_b90c8a6e0d37c80d: function(arg0, arg1, arg2) {
            arg0.strokeStyle = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_textAlign_0a32c51401892c11: function(arg0, arg1, arg2) {
            arg0.textAlign = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_textBaseline_ff2e3c5c84684b23: function(arg0, arg1, arg2) {
            arg0.textBaseline = getStringFromWasm0(arg1, arg2);
        },
        __wbg_set_width_5f89a551b5472887: function(arg0, arg1) {
            arg0.width = arg1 >>> 0;
        },
        __wbg_shaderSource_519d0f56b613b2f9: function(arg0, arg1, arg2, arg3) {
            arg0.shaderSource(arg1, getStringFromWasm0(arg2, arg3));
        },
        __wbg_static_accessor_GLOBAL_THIS_003ee833af9699fc: function() {
            const ret = typeof globalThis === 'undefined' ? undefined : globalThis;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_GLOBAL_e4293fb22cbe77da: function() {
            const ret = typeof global === 'undefined' ? undefined : global;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_SELF_53bb20457401453d: function() {
            const ret = typeof self === 'undefined' ? undefined : self;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_static_accessor_WINDOW_b5e0810bfecb7feb: function() {
            const ret = typeof window === 'undefined' ? undefined : window;
            return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
        },
        __wbg_stencilFunc_4eff2293c1db9e2b: function(arg0, arg1, arg2, arg3) {
            arg0.stencilFunc(arg1 >>> 0, arg2, arg3 >>> 0);
        },
        __wbg_stencilMask_6d5dbf91337de94e: function(arg0, arg1) {
            arg0.stencilMask(arg1 >>> 0);
        },
        __wbg_stencilOp_8303d59486f93ed5: function(arg0, arg1, arg2, arg3) {
            arg0.stencilOp(arg1 >>> 0, arg2 >>> 0, arg3 >>> 0);
        },
        __wbg_strokeText_f92a37fdafaa444f: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4) {
            arg0.strokeText(getStringFromWasm0(arg1, arg2), arg3, arg4);
        }, arguments); },
        __wbg_texImage2D_020b851378791551: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
            arg0.texImage2D(arg1 >>> 0, arg2, arg3, arg4 >>> 0, arg5 >>> 0, arg6);
        }, arguments); },
        __wbg_texImage2D_124290bfbb2c4a8f: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
            arg0.texImage2D(arg1 >>> 0, arg2, arg3, arg4 >>> 0, arg5 >>> 0, arg6);
        }, arguments); },
        __wbg_texImage2D_170b4cef4a56a388: function() { return handleError(function (arg0, arg1, arg2, arg3, arg4, arg5, arg6, arg7, arg8, arg9, arg10) {
            arg0.texImage2D(arg1 >>> 0, arg2, arg3, arg4, arg5, arg6, arg7 >>> 0, arg8 >>> 0, arg9 === 0 ? undefined : getArrayU8FromWasm0(arg9, arg10));
        }, arguments); },
        __wbg_texParameteri_e24e4fdc17153838: function(arg0, arg1, arg2, arg3) {
            arg0.texParameteri(arg1 >>> 0, arg2 >>> 0, arg3);
        },
        __wbg_uniform1f_fe417acc7c7a1dc5: function(arg0, arg1, arg2) {
            arg0.uniform1f(arg1, arg2);
        },
        __wbg_uniform1i_778a02a48ecdceed: function(arg0, arg1, arg2) {
            arg0.uniform1i(arg1, arg2);
        },
        __wbg_uniformMatrix3fv_15b2b1f5505b8506: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.uniformMatrix3fv(arg1, arg2 !== 0, getArrayF32FromWasm0(arg3, arg4));
        },
        __wbg_useProgram_d9c24a7d8632c4c1: function(arg0, arg1) {
            arg0.useProgram(arg1);
        },
        __wbg_vertexAttribPointer_39b706eb26c50057: function(arg0, arg1, arg2, arg3, arg4, arg5, arg6) {
            arg0.vertexAttribPointer(arg1 >>> 0, arg2, arg3 >>> 0, arg4 !== 0, arg5, arg6);
        },
        __wbg_viewport_cdae9e8b2f33343d: function(arg0, arg1, arg2, arg3, arg4) {
            arg0.viewport(arg1, arg2, arg3, arg4);
        },
        __wbg_width_28f5533f1b3b5abc: function(arg0) {
            const ret = arg0.width;
            return ret;
        },
        __wbg_width_babc5dc7654771b1: function(arg0) {
            const ret = arg0.width;
            return ret;
        },
        __wbindgen_generic_0000000000000001: function(arg0, arg1) {
            // Cast intrinsic for `Ref(Slice(U16)) -> NamedExternref("Uint16Array")`.
            const ret = getArrayU16FromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_generic_0000000000000002: function(arg0, arg1) {
            // Cast intrinsic for `Ref(Slice(U32)) -> NamedExternref("Uint32Array")`.
            const ret = getArrayU32FromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_generic_0000000000000003: function(arg0, arg1) {
            // Cast intrinsic for `Ref(String) -> Externref`.
            const ret = getStringFromWasm0(arg0, arg1);
            return ret;
        },
        __wbindgen_init_externref_table: function() {
            const table = wasm.__wbindgen_externrefs;
            table.set(0, undefined);
            table.set(1024, undefined);
            table.set(1025, null);
            table.set(1026, true);
            table.set(1027, false);
        },
    };
    return {
        __proto__: null,
        "./iskra_engine_bg.js": import0,
    };
}

const EngineFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_engine_free(ptr, 1));

function addToExternrefTable0(obj) {
    const idx = wasm.__externref_table_alloc();
    wasm.__wbindgen_externrefs.set(idx, obj);
    return idx;
}

function getArrayF32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayF64FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getFloat64ArrayMemory0().subarray(ptr / 8, ptr / 8 + len);
}

function getArrayI32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getInt32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU16FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint16ArrayMemory0().subarray(ptr / 2, ptr / 2 + len);
}

function getArrayU32FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint32ArrayMemory0().subarray(ptr / 4, ptr / 4 + len);
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedDataViewMemory0 = null;
function getDataViewMemory0() {
    if (cachedDataViewMemory0 === null || cachedDataViewMemory0.buffer.detached === true || (cachedDataViewMemory0.buffer.detached === undefined && cachedDataViewMemory0.buffer !== wasm.memory.buffer)) {
        cachedDataViewMemory0 = new DataView(wasm.memory.buffer);
    }
    return cachedDataViewMemory0;
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

let cachedFloat64ArrayMemory0 = null;
function getFloat64ArrayMemory0() {
    if (cachedFloat64ArrayMemory0 === null || cachedFloat64ArrayMemory0.byteLength === 0) {
        cachedFloat64ArrayMemory0 = new Float64Array(wasm.memory.buffer);
    }
    return cachedFloat64ArrayMemory0;
}

let cachedInt32ArrayMemory0 = null;
function getInt32ArrayMemory0() {
    if (cachedInt32ArrayMemory0 === null || cachedInt32ArrayMemory0.byteLength === 0) {
        cachedInt32ArrayMemory0 = new Int32Array(wasm.memory.buffer);
    }
    return cachedInt32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint16ArrayMemory0 = null;
function getUint16ArrayMemory0() {
    if (cachedUint16ArrayMemory0 === null || cachedUint16ArrayMemory0.byteLength === 0) {
        cachedUint16ArrayMemory0 = new Uint16Array(wasm.memory.buffer);
    }
    return cachedUint16ArrayMemory0;
}

let cachedUint32ArrayMemory0 = null;
function getUint32ArrayMemory0() {
    if (cachedUint32ArrayMemory0 === null || cachedUint32ArrayMemory0.byteLength === 0) {
        cachedUint32ArrayMemory0 = new Uint32Array(wasm.memory.buffer);
    }
    return cachedUint32ArrayMemory0;
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function handleError(f, args) {
    try {
        return f.apply(this, args);
    } catch (e) {
        const idx = addToExternrefTable0(e);
        wasm.__wbindgen_exn_store(idx);
    }
}

function isLikeNone(x) {
    return x === undefined || x === null;
}

function passArray32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getUint32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function passStringToWasm0(arg, malloc, realloc) {
    if (realloc === undefined) {
        const buf = cachedTextEncoder.encode(arg);
        const ptr = malloc(buf.length, 1) >>> 0;
        getUint8ArrayMemory0().subarray(ptr, ptr + buf.length).set(buf);
        WASM_VECTOR_LEN = buf.length;
        return ptr;
    }

    let len = arg.length;
    let ptr = malloc(len, 1) >>> 0;

    const mem = getUint8ArrayMemory0();

    let offset = 0;

    for (; offset < len; offset++) {
        const code = arg.charCodeAt(offset);
        if (code > 0x7F) break;
        mem[ptr + offset] = code;
    }
    if (offset !== len) {
        if (offset !== 0) {
            arg = arg.slice(offset);
        }
        ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
        const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
        const ret = cachedTextEncoder.encodeInto(arg, view);

        offset += ret.written;
        ptr = realloc(ptr, len, offset, 1) >>> 0;
    }

    WASM_VECTOR_LEN = offset;
    return ptr;
}

function takeFromExternrefTable0(idx) {
    const value = wasm.__wbindgen_externrefs.get(idx);
    wasm.__externref_table_dealloc(idx);
    return value;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

const cachedTextEncoder = new TextEncoder();

if (!('encodeInto' in cachedTextEncoder)) {
    cachedTextEncoder.encodeInto = function (arg, view) {
        const buf = cachedTextEncoder.encode(arg);
        view.set(buf);
        return {
            read: arg.length,
            written: buf.length
        };
    };
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedDataViewMemory0 = null;
    cachedFloat32ArrayMemory0 = null;
    cachedFloat64ArrayMemory0 = null;
    cachedInt32ArrayMemory0 = null;
    cachedUint16ArrayMemory0 = null;
    cachedUint32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    wasm.__wbindgen_start();
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('iskra_engine_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
