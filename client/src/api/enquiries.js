import { get, patch, post } from './http.js';

export const create = (body) => post('/enquiries', body);
export const list = (params) => get('/enquiries', params);
export const getOne = (id) => get(`/enquiries/${id}`);
export const reply = (id, message) => post(`/enquiries/${id}/replies`, { message });
export const setStatus = (id, status) => patch(`/enquiries/${id}/status`, { status });
export const markRead = (id) => post(`/enquiries/${id}/read`, {});
export const setSold = (id, sold) => patch(`/enquiries/${id}/sold`, { sold });
export const review = (id, body) => post(`/enquiries/${id}/review`, body);
