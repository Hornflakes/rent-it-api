import express from 'express';
import CarController from '../controllers/car';
import OrderController from '../controllers/order';
import UserController from '../controllers/user';
import asyncHandler from '../middleware/asyncHandler';
import { loginLimiter, registerLimiter, usernameExistsLimiter } from '../middleware/rateLimit';
import requireRole from '../middleware/requireRole';
import verifyAccessToken from '../middleware/verifyAccessToken';

const router = express.Router();

router.get('/users/exists', usernameExistsLimiter, asyncHandler(UserController.usernameExists));
router.post('/users/register', registerLimiter, asyncHandler(UserController.addUser));
router.post('/users/login', loginLimiter, asyncHandler(UserController.login));
router.post('/users/logout', asyncHandler(UserController.logout));
router.post('/users/refresh-token', asyncHandler(UserController.handleRefreshToken));

router.get('/orders', verifyAccessToken, asyncHandler(OrderController.getOrders));
router.get('/orders/:id/available-cars', verifyAccessToken, asyncHandler(OrderController.getAvailableCars));
router.post('/orders', verifyAccessToken, asyncHandler(OrderController.addOrder));
router.patch('/orders', verifyAccessToken, asyncHandler(OrderController.updateOrder));
router.delete('/orders', verifyAccessToken, asyncHandler(OrderController.deleteOrder));

router.get('/cars', verifyAccessToken, asyncHandler(CarController.getCars));
router.put('/cars', verifyAccessToken, requireRole('admin'), asyncHandler(CarController.updateCar));

export = router;
