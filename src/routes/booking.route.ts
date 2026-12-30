import { Router } from 'express';
import { searchBookingCatalog,createBookableResource, getUserBookings , checkAvailability, confirmBooking , getAllBookings , addResourceAvailabilities, updateBooking} from '../controllers/booking.controller.js';
import { requireUser } from '../middlewares/auth.middleware.js';

const router = Router();
router.get('/catalog', searchBookingCatalog);
router.post('/check', checkAvailability);
router.post('/confirm', confirmBooking);
router.post('/resource', requireUser, createBookableResource);
router.get('/get-booking' , requireUser, getUserBookings)
router.get('/getall' , requireUser, getAllBookings);
router.put('/resource/availabilities' , requireUser, addResourceAvailabilities)
router.put('/:id/status', requireUser, updateBooking);
export default router;
